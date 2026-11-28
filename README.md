# Apothecary Express — E-Pharmaceutical Supply Chain & Order Fulfillment Platform

> **"Smarter Pharmaceutical Supply. Safer Medicine Delivery."**

## Architecture Overview

Apothecary Express provides both:
1. **Live Integrated Full-Stack Runtime (`server.ts` + React SPA)** running on port `3000` with SQLite `BEGIN IMMEDIATE` pessimistic row-locking, JWT + BCrypt RBAC across 6 roles (`ADMIN`, `SUPPLIER`, `WAREHOUSE_MANAGER`, `PHARMACIST`, `CUSTOMER`, `DELIVERY_PARTNER`), FEFO batch reservation, Order/Payment Saga compensation, OpenAPI 3.0 spec (`/api/openapi.json`), and live Recharts operations dashboards.
2. **Java 21 / Spring Boot 3.x Microservices Suite (`/microservices/`)** with 9 independent services:
   - `eureka-server` (`8761`)
   - `api-gateway` (`8080`)
   - `user-service` (`8081`)
   - `medicine-service` (`8082`)
   - `order-service` (`8083`)
   - `payment-service` (`8084`)
   - `supplier-service` (`8085`)
   - `warehouse-service` (`8086`)
   - `delivery-service` (`8087`)
   plus independent MySQL schemas (`database/init.sql`), Redis, Nginx, and `docker-compose.yml`.

## Quick Start (Integrated Full-Stack App)

```bash
npm install
npm run dev
```

Open `http://localhost:3000`:
- **Claim Initial Admin**: Open **Sign In -> Claim Admin** (or set `ADMIN_PASSCODE` in environment secrets) to create your Administrator account.
- **Role-Based Dashboards**:
  - `/admin` — Governance, 12 KPI analytics, 9 CSV/PDF reports, procurement, recalls, refunds, audit logs, concurrency lab
  - `/warehouse` — Multi-warehouse transfers, PO receiving, batch QC quarantine, 30/60/90d expiry alerts
  - `/pharmacist` — Prescription review queue (`APPROVED` / `RESUBMISSION_REQUIRED` / `REJECTED`), compliance
  - `/supplier` — License verification status, PO acknowledgement & dispatch updates
  - `/delivery` — Assigned cold-chain shipments & proof-of-delivery updates
- **Customer Portal**: Register with a unique phone number, search medicines, upload `.pdf/.jpg/.png` prescriptions (`<= 5MB`), checkout with UPI/Card/NetBanking/COD, track deliveries, and file returns.

## Automated Verification

```bash
npx tsx --test tests/apothecary.test.ts
```

## Docker Compose (Spring Boot Microservices + MySQL + Redis + Nginx)

```bash
docker compose up --build
```
- Eureka Discovery Dashboard: `http://localhost:8761`
- Spring Cloud API Gateway: `http://localhost:8080`
- React Frontend (Nginx): `http://localhost:5173`
- Postman Collection: `postman/Apothecary_Express.postman_collection.json`
