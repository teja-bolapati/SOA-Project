package com.apothecary.payment;

import jakarta.persistence.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@SpringBootApplication
public class PaymentServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(PaymentServiceApplication.class, args);
  }
}

@Entity
@Table(name = "payments")
class PaymentEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  @Column(unique = true)
  public String transactionId;
  public Long orderId;
  public Long customerId;
  public BigDecimal amount;
  public String method;
  public String status;
  public String maskedReference;
}

interface PaymentRepository extends JpaRepository<PaymentEntity, Long> {
  List<PaymentEntity> findByOrderId(Long orderId);
}

record PayReq(Long orderId, Long customerId, BigDecimal amount, String method, String maskedReference, boolean simulateFailure) {}

@RestController
@RequestMapping("/api/payments")
class PaymentController {
  private final PaymentRepository repo;

  PaymentController(PaymentRepository repo) {
    this.repo = repo;
  }

  @PostMapping
  public PaymentEntity process(@RequestBody PayReq req) {
    PaymentEntity p = new PaymentEntity();
    p.transactionId = "TXN-" + UUID.randomUUID().toString().substring(0, 10).toUpperCase();
    p.orderId = req.orderId();
    p.customerId = req.customerId();
    p.amount = req.amount();
    p.method = req.method();
    p.maskedReference = req.maskedReference();
    p.status = req.simulateFailure() ? "FAILED" : "SUCCESS";
    return repo.save(p);
  }

  @GetMapping("/{id}")
  public PaymentEntity get(@PathVariable Long id) {
    return repo.findById(id)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment not found"));
  }

  @GetMapping("/order/{orderId}")
  public List<PaymentEntity> byOrder(@PathVariable Long orderId) {
    return repo.findByOrderId(orderId);
  }

  @PostMapping("/{id}/refund")
  public PaymentEntity refund(@PathVariable Long id) {
    PaymentEntity p = get(id);
    if (!"SUCCESS".equals(p.status)) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "Only successful payments can be refunded");
    }
    p.status = "REFUNDED";
    return repo.save(p);
  }
}
