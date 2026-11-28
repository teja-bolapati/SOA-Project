package com.apothecary.medicine;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.time.LocalDate;
import java.util.List;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class MedicineConcurrencyTest {

  @Autowired
  InventoryReservationService reservationService;

  @Autowired
  MedicineBatchRepository batchRepository;

  @Test
  void simultaneousOrdersCannotOversellTenUnits() throws Exception {
    MedicineBatchEntity batch = new MedicineBatchEntity();
    batch.medicineId = 999L;
    batch.batchNumber = "JUNIT-CONC-10";
    batch.manufacturingDate = LocalDate.now().minusMonths(1);
    batch.expiryDate = LocalDate.now().plusYears(1);
    batch.totalQuantity = 10;
    batch.reservedQuantity = 0;
    batch.warehouseLocation = "WH-TEST";
    batch = batchRepository.save(batch);

    ExecutorService pool = Executors.newFixedThreadPool(2);
    Future<Boolean> orderA = pool.submit(() -> {
      try {
        reservationService.reserveFefo(999L, 7, "junit-idem-A");
        return true;
      } catch (Exception e) {
        return false;
      }
    });
    Future<Boolean> orderB = pool.submit(() -> {
      try {
        reservationService.reserveFefo(999L, 5, "junit-idem-B");
        return true;
      } catch (Exception e) {
        return false;
      }
    });

    List<Boolean> outcomes = List.of(orderA.get(), orderB.get());
    long successCount = outcomes.stream().filter(Boolean::booleanValue).count();
    assertEquals(1, successCount);

    MedicineBatchEntity refreshed = batchRepository.findById(batch.id).orElseThrow();
    assertTrue(refreshed.reservedQuantity <= 10);
    assertTrue(refreshed.availableQuantity() >= 0);
  }
}
