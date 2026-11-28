package com.apothecary.medicine;

import jakarta.persistence.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@SpringBootApplication
public class MedicineServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(MedicineServiceApplication.class, args);
  }
}

@Entity
@Table(name = "medicines")
class MedicineEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  public String name;
  public String genericName;
  public String brand;
  public String category;
  public String manufacturer;
  public BigDecimal unitPrice;
  public int minStockLevel = 20;
  public boolean prescriptionRequired;
  @Version
  public Long version;
}

@Entity
@Table(name = "medicine_batches")
class MedicineBatchEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  public Long medicineId;
  public String batchNumber;
  public LocalDate manufacturingDate;
  public LocalDate expiryDate;
  public int totalQuantity;
  public int reservedQuantity = 0;
  public String warehouseLocation;
  @Version
  public Long version;

  public int availableQuantity() {
    return Math.max(0, totalQuantity - reservedQuantity);
  }
}

@Entity
@Table(name = "stock_reservations")
class StockReservationEntity {
  @Id
  public String id;
  public String idempotencyKey;
  public Long medicineId;
  public Long batchId;
  public int quantity;
  public String status; // RESERVED, CONFIRMED, RELEASED
}

interface MedicineRepository extends JpaRepository<MedicineEntity, Long> {}

interface MedicineBatchRepository extends JpaRepository<MedicineBatchEntity, Long> {
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("SELECT b FROM MedicineBatchEntity b WHERE b.medicineId = :medId AND b.expiryDate > :today AND (b.totalQuantity - b.reservedQuantity) > 0 ORDER BY b.expiryDate ASC, b.id ASC")
  List<MedicineBatchEntity> findValidFefoBatchesForUpdate(@Param("medId") Long medId, @Param("today") LocalDate today);
}

interface StockReservationRepository extends JpaRepository<StockReservationEntity, String> {
  List<StockReservationEntity> findByIdempotencyKeyAndMedicineIdAndStatusIn(String key, Long medId, List<String> statuses);
}

record ReserveRequest(int quantity, String idempotencyKey) {}
record ReservationActionRequest(String reservationId) {}

@Service
class InventoryReservationService {
  private final MedicineBatchRepository batchRepo;
  private final StockReservationRepository resRepo;

  InventoryReservationService(MedicineBatchRepository batchRepo, StockReservationRepository resRepo) {
    this.batchRepo = batchRepo;
    this.resRepo = resRepo;
  }

  @Transactional
  public List<StockReservationEntity> reserveFefo(Long medicineId, int qty, String idempotencyKey) {
    if (qty <= 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Quantity must be positive");
    List<StockReservationEntity> existing = resRepo.findByIdempotencyKeyAndMedicineIdAndStatusIn(
        idempotencyKey, medicineId, List.of("RESERVED", "CONFIRMED"));
    if (!existing.isEmpty()) return existing;

    List<MedicineBatchEntity> batches = batchRepo.findValidFefoBatchesForUpdate(medicineId, LocalDate.now());
    int available = batches.stream().mapToInt(MedicineBatchEntity::availableQuantity).sum();
    if (available < qty) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "Insufficient non-expired stock");
    }

    int remaining = qty;
    List<StockReservationEntity> created = new ArrayList<>();
    for (MedicineBatchEntity batch : batches) {
      if (remaining <= 0) break;
      int take = Math.min(remaining, batch.availableQuantity());
      batch.reservedQuantity += take;
      batchRepo.save(batch);

      StockReservationEntity res = new StockReservationEntity();
      res.id = "RES-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
      res.idempotencyKey = idempotencyKey;
      res.medicineId = medicineId;
      res.batchId = batch.id;
      res.quantity = take;
      res.status = "RESERVED";
      created.add(resRepo.save(res));
      remaining -= take;
    }
    return created;
  }

  @Transactional
  public void confirmDeduction(String reservationId) {
    StockReservationEntity res = resRepo.findById(reservationId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Reservation not found"));
    if (!"RESERVED".equals(res.status)) return;
    MedicineBatchEntity batch = batchRepo.findById(res.batchId).orElseThrow();
    if (batch.totalQuantity < res.quantity || batch.reservedQuantity < res.quantity) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "Invalid batch state");
    }
    batch.totalQuantity -= res.quantity;
    batch.reservedQuantity -= res.quantity;
    batchRepo.save(batch);
    res.status = "CONFIRMED";
    resRepo.save(res);
  }

  @Transactional
  public void releaseReservation(String reservationId) {
    StockReservationEntity res = resRepo.findById(reservationId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Reservation not found"));
    if (!"RESERVED".equals(res.status)) return;
    MedicineBatchEntity batch = batchRepo.findById(res.batchId).orElseThrow();
    batch.reservedQuantity = Math.max(0, batch.reservedQuantity - res.quantity);
    batchRepo.save(batch);
    res.status = "RELEASED";
    resRepo.save(res);
  }
}

@RestController
@RequestMapping("/api/medicines")
class MedicineController {
  private final MedicineRepository medRepo;
  private final InventoryReservationService inventoryService;

  MedicineController(MedicineRepository medRepo, InventoryReservationService inventoryService) {
    this.medRepo = medRepo;
    this.inventoryService = inventoryService;
  }

  @GetMapping
  public List<MedicineEntity> listAll() {
    return medRepo.findAll();
  }

  @PostMapping("/{id}/reserve")
  public List<StockReservationEntity> reserve(@PathVariable Long id, @RequestBody ReserveRequest req) {
    return inventoryService.reserveFefo(id, req.quantity(), req.idempotencyKey());
  }

  @PostMapping("/{id}/confirm-deduction")
  public Map<String, Boolean> confirm(@RequestBody ReservationActionRequest req) {
    inventoryService.confirmDeduction(req.reservationId());
    return Map.of("confirmed", true);
  }

  @PostMapping("/{id}/release")
  public Map<String, Boolean> release(@RequestBody ReservationActionRequest req) {
    inventoryService.releaseReservation(req.reservationId());
    return Map.of("released", true);
  }
}
