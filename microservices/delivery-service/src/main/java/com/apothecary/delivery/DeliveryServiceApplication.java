package com.apothecary.delivery;

import jakarta.persistence.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.*;

@SpringBootApplication
public class DeliveryServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(DeliveryServiceApplication.class, args);
  }
}

@Entity
@Table(name = "shipments")
class ShipmentEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  @Column(unique = true)
  public String shipmentNumber;
  @Column(unique = true)
  public Long orderId;
  public String trackingNumber;
  public Long deliveryPartnerId;
  public String deliveryPartnerName;
  public String packageDetails;
  public String status = "ASSIGNED";
  public String proofOfDelivery;
  public String deliveredAt;
  public Instant createdAt = Instant.now();
}

interface ShipmentRepository extends JpaRepository<ShipmentEntity, Long> {
  List<ShipmentEntity> findByDeliveryPartnerId(Long deliveryPartnerId);
  Optional<ShipmentEntity> findByOrderId(Long orderId);
}

@RestController
@RequestMapping("/api/deliveries")
class DeliveryController {
  private final ShipmentRepository repo;

  DeliveryController(ShipmentRepository repo) {
    this.repo = repo;
  }

  @GetMapping
  public List<ShipmentEntity> listShipments(@RequestParam(required = false) Long partnerId) {
    return partnerId != null ? repo.findByDeliveryPartnerId(partnerId) : repo.findAll();
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public ShipmentEntity createShipment(@RequestBody ShipmentEntity req) {
    if (req.orderId == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "orderId is required");
    }
    if (repo.findByOrderId(req.orderId).isPresent()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "Shipment already exists for order");
    }
    req.shipmentNumber = "SHP-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
    req.status = "ASSIGNED";
    return repo.save(req);
  }

  @PutMapping("/{id}/assign")
  public ShipmentEntity assignPartner(@PathVariable Long id, @RequestBody Map<String, Object> body) {
    ShipmentEntity s = repo.findById(id)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Shipment not found"));
    Object partnerIdObj = body.get("deliveryPartnerId");
    if (partnerIdObj == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "deliveryPartnerId is required");
    }
    s.deliveryPartnerId = Long.valueOf(String.valueOf(partnerIdObj));
    s.deliveryPartnerName = String.valueOf(body.getOrDefault("deliveryPartnerName", "Assigned Partner"));
    return repo.save(s);
  }

  @PutMapping("/{id}/status")
  public ShipmentEntity updateStatus(@PathVariable Long id, @RequestBody Map<String, String> body) {
    ShipmentEntity s = repo.findById(id)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Shipment not found"));
    String next = body.getOrDefault("status", s.status);
    Set<String> allowed = Set.of("ASSIGNED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERY_FAILED");
    if (!allowed.contains(next)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid shipment status");
    }
    s.status = next;
    if (body.containsKey("proofOfDelivery")) {
      s.proofOfDelivery = body.get("proofOfDelivery");
    }
    if ("DELIVERED".equals(next)) {
      s.deliveredAt = Instant.now().toString();
    }
    return repo.save(s);
  }
}
