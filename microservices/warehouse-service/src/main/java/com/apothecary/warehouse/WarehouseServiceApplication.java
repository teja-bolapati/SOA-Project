package com.apothecary.warehouse;

import jakarta.persistence.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

@SpringBootApplication
public class WarehouseServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(WarehouseServiceApplication.class, args);
  }
}

@Entity
@Table(name = "warehouses")
class WarehouseEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  @Column(unique = true)
  public String code;
  public String name;
  public String city;
  public String managerName;
  public int capacity = 5000;
}

@Entity
@Table(name = "warehouse_transfers")
class WarehouseTransferEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  @Column(unique = true)
  public String transferNumber;
  public String sourceWarehouse;
  public String destWarehouse;
  public Long medicineId;
  public String batchNumber;
  public int quantity;
  public String status = "REQUESTED";
}

@Entity
@Table(name = "medicine_recalls")
class MedicineRecallEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  @Column(unique = true)
  public String recallNumber;
  public Long batchId;
  public String batchNumber;
  public String severity = "CLASS_I";
  public String reason;
  public String status = "ACTIVE";
}

interface WarehouseRepository extends JpaRepository<WarehouseEntity, Long> {}
interface TransferRepository extends JpaRepository<WarehouseTransferEntity, Long> {}
interface RecallRepository extends JpaRepository<MedicineRecallEntity, Long> {}

@RestController
@RequestMapping("/api")
class WarehouseController {
  private final WarehouseRepository whRepo;
  private final TransferRepository trfRepo;
  private final RecallRepository recallRepo;

  WarehouseController(WarehouseRepository whRepo, TransferRepository trfRepo, RecallRepository recallRepo) {
    this.whRepo = whRepo;
    this.trfRepo = trfRepo;
    this.recallRepo = recallRepo;
  }

  @GetMapping("/warehouses")
  public List<WarehouseEntity> listWarehouses() {
    return whRepo.findAll();
  }

  @PostMapping("/warehouses")
  @ResponseStatus(HttpStatus.CREATED)
  public WarehouseEntity createWarehouse(@RequestBody WarehouseEntity w) {
    return whRepo.save(w);
  }

  @GetMapping("/warehouses/transfers")
  public List<WarehouseTransferEntity> listTransfers() {
    return trfRepo.findAll();
  }

  @PostMapping("/warehouses/transfers")
  @ResponseStatus(HttpStatus.CREATED)
  public WarehouseTransferEntity createTransfer(@RequestBody WarehouseTransferEntity trf) {
    if (Objects.equals(trf.sourceWarehouse, trf.destWarehouse)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Source and destination warehouses must differ");
    }
    trf.transferNumber = "TRF-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
    trf.status = "REQUESTED";
    return trfRepo.save(trf);
  }

  @GetMapping("/recalls")
  public List<MedicineRecallEntity> listRecalls() {
    return recallRepo.findAll();
  }

  @PostMapping("/recalls")
  @ResponseStatus(HttpStatus.CREATED)
  public MedicineRecallEntity initiateRecall(@RequestBody MedicineRecallEntity recall) {
    recall.recallNumber = "RCL-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
    recall.status = "ACTIVE";
    return recallRepo.save(recall);
  }
}
