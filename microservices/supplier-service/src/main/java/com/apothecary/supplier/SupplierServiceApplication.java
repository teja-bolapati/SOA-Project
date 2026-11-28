package com.apothecary.supplier;

import jakarta.persistence.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@SpringBootApplication
public class SupplierServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(SupplierServiceApplication.class, args);
  }
}

@Entity
@Table(name = "suppliers")
class SupplierEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  public String companyName;
  public String contactPerson;
  @Column(unique = true)
  public String email;
  public String licenseNumber;
  public String verificationStatus = "PENDING"; // PENDING, APPROVED, REJECTED
}

@Entity
@Table(name = "purchase_orders")
class PurchaseOrderEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  @Column(unique = true)
  public String poNumber;
  public Long supplierId;
  public Long warehouseId;
  public String status = "PENDING_APPROVAL";
  public String supplierAckStatus = "PENDING";
  public BigDecimal totalAmount = BigDecimal.ZERO;
  public LocalDate expectedDeliveryDate;
}

interface SupplierRepository extends JpaRepository<SupplierEntity, Long> {}
interface PurchaseOrderRepository extends JpaRepository<PurchaseOrderEntity, Long> {}

record VerifyRequest(String status, String remarks) {}
record CreatePoRequest(Long supplierId, Long warehouseId, LocalDate expectedDeliveryDate, BigDecimal totalAmount) {}

@RestController
@RequestMapping("/api")
class SupplierProcurementController {
  private final SupplierRepository supplierRepo;
  private final PurchaseOrderRepository poRepo;

  SupplierProcurementController(SupplierRepository supplierRepo, PurchaseOrderRepository poRepo) {
    this.supplierRepo = supplierRepo;
    this.poRepo = poRepo;
  }

  @GetMapping("/suppliers")
  public List<SupplierEntity> listSuppliers() {
    return supplierRepo.findAll();
  }

  @PostMapping("/suppliers")
  @ResponseStatus(HttpStatus.CREATED)
  public SupplierEntity createSupplier(@RequestBody SupplierEntity supplier) {
    supplier.verificationStatus = "PENDING";
    return supplierRepo.save(supplier);
  }

  @PutMapping("/suppliers/{id}/verify")
  public SupplierEntity verifySupplier(@PathVariable Long id, @RequestBody VerifyRequest req) {
    SupplierEntity sup = supplierRepo.findById(id)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Supplier not found"));
    sup.verificationStatus = req.status();
    return supplierRepo.save(sup);
  }

  @GetMapping("/procurement/orders")
  public List<PurchaseOrderEntity> listOrders() {
    return poRepo.findAll();
  }

  @PostMapping("/procurement/orders")
  @ResponseStatus(HttpStatus.CREATED)
  @Transactional
  public PurchaseOrderEntity createPurchaseOrder(@RequestBody CreatePoRequest req) {
    SupplierEntity sup = supplierRepo.findById(req.supplierId())
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Supplier not found"));
    if (!"APPROVED".equals(sup.verificationStatus)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Unverified suppliers cannot fulfill Purchase Orders");
    }
    PurchaseOrderEntity po = new PurchaseOrderEntity();
    po.poNumber = "PO-" + LocalDate.now().getYear() + "-" + UUID.randomUUID().toString().substring(0, 4).toUpperCase();
    po.supplierId = req.supplierId();
    po.warehouseId = req.warehouseId();
    po.expectedDeliveryDate = req.expectedDeliveryDate();
    po.totalAmount = req.totalAmount();
    return poRepo.save(po);
  }
}
