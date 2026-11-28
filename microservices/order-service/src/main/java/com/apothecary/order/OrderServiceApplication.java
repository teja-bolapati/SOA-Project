package com.apothecary.order;

import jakarta.persistence.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.openfeign.EnableFeignClients;
import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.*;

@SpringBootApplication
@EnableFeignClients
public class OrderServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(OrderServiceApplication.class, args);
  }
}

@FeignClient(name = "MEDICINE-SERVICE")
interface MedicineClient {
  @PostMapping("/api/medicines/{id}/reserve")
  List<Map<String, Object>> reserve(@PathVariable("id") Long medicineId, @RequestBody Map<String, Object> body);

  @PostMapping("/api/medicines/{id}/release")
  Map<String, Boolean> release(@PathVariable("id") Long medicineId, @RequestBody Map<String, String> body);

  @PostMapping("/api/medicines/{id}/confirm-deduction")
  Map<String, Boolean> confirmDeduction(@PathVariable("id") Long medicineId, @RequestBody Map<String, String> body);
}

@FeignClient(name = "PAYMENT-SERVICE")
interface PaymentClient {
  @PostMapping("/api/payments")
  Map<String, Object> processPayment(@RequestBody Map<String, Object> body);
}

@Entity
@Table(name = "orders")
class OrderEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  public String orderNumber;
  public Long customerId;
  @Column(unique = true, nullable = false)
  public String idempotencyKey;
  public BigDecimal totalAmount;
  public String paymentStatus;
  public String orderStatus;
  public String deliveryAddress;
  public String trackingNumber;
}

interface OrderRepository extends JpaRepository<OrderEntity, Long> {
  Optional<OrderEntity> findByIdempotencyKey(String key);
  List<OrderEntity> findByCustomerIdOrderByIdDesc(Long customerId);
}

record OrderItemReq(Long medicineId, int quantity, BigDecimal unitPrice) {}
record CreateOrderReq(Long customerId, String idempotencyKey, List<OrderItemReq> items, String deliveryAddress) {}

@Service
class OrderOrchestrationService {
  private final OrderRepository orderRepo;
  private final MedicineClient medicineClient;

  OrderOrchestrationService(OrderRepository orderRepo, MedicineClient medicineClient) {
    this.orderRepo = orderRepo;
    this.medicineClient = medicineClient;
  }

  @Transactional
  public OrderEntity createOrderSaga(CreateOrderReq req) {
    Optional<OrderEntity> existing = orderRepo.findByIdempotencyKey(req.idempotencyKey());
    if (existing.isPresent()) return existing.get();

    List<Map<String, Object>> reservedItems = new ArrayList<>();
    try {
      for (OrderItemReq item : req.items()) {
        List<Map<String, Object>> allocs = medicineClient.reserve(
            item.medicineId(),
            Map.of("quantity", item.quantity(), "idempotencyKey", req.idempotencyKey()));
        reservedItems.addAll(allocs);
      }
    } catch (Exception ex) {
      // Compensating action: release all prior reservations on multi-item failure
      for (Map<String, Object> r : reservedItems) {
        Long medId = Long.valueOf(String.valueOf(r.get("medicineId")));
        String resId = String.valueOf(r.get("id"));
        medicineClient.release(medId, Map.of("reservationId", resId));
      }
      throw ex;
    }

    BigDecimal total = req.items().stream()
        .map(i -> i.unitPrice().multiply(BigDecimal.valueOf(i.quantity())))
        .reduce(BigDecimal.ZERO, BigDecimal::add);

    OrderEntity order = new OrderEntity();
    order.orderNumber = "ORD-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    order.customerId = req.customerId();
    order.idempotencyKey = req.idempotencyKey();
    order.totalAmount = total;
    order.paymentStatus = "PENDING";
    order.orderStatus = "PAYMENT_PENDING";
    order.deliveryAddress = req.deliveryAddress();
    order.trackingNumber = "APX-TRK-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    return orderRepo.save(order);
  }
}

@RestController
@RequestMapping("/api/orders")
class OrderController {
  private final OrderOrchestrationService saga;
  private final OrderRepository repo;

  OrderController(OrderOrchestrationService saga, OrderRepository repo) {
    this.saga = saga;
    this.repo = repo;
  }

  @PostMapping
  public OrderEntity create(@RequestBody CreateOrderReq req) {
    return saga.createOrderSaga(req);
  }

  @GetMapping
  public List<OrderEntity> list() {
    return repo.findAll();
  }

  @GetMapping("/user/{userId}")
  public List<OrderEntity> byUser(@PathVariable Long userId) {
    return repo.findByCustomerIdOrderByIdDesc(userId);
  }
}
