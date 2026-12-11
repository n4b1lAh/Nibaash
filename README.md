# নিবাস (Nibash) — Property Accounting & Management System

Complete, secure, bilingual (**English & বাংলা**) Rental Property Accounting & Management System built for managing multiple residential and commercial rental properties with centralized Admin control, strict property-scoped Cashier access, thermal POS receipts (58mm & 80mm, zero monetary amounts), full audit logging, monthly reports with Excel/PDF/JPG export, and verified automatic database backups.

## Quick Start

```bash
# 1. Install all dependencies (already installed)
npm run install:all

# 2. Run automated end-to-end accounting & RBAC tests
npm test

# 3. Start in development mode (API on :4000 + Vite HMR on :5173)
npm run dev

# OR build and run production server (API + UI on http://localhost:4000)
npm run build
npm start
```

## Demo Accounts (Seeded Automatically on First Run)

| Role | Username | Password | Scope |
|---|---|---|---|
| **Super Admin / Owner** | `admin` | `admin123` | All 4 properties (Combined + Individual), Expenses, Deposit Refunds, Backups |
| **Cashier 1** | `cashier1` | `cashier123` | Dhanmondi Heights ONLY |
| **Cashier 2** | `cashier2` | `cashier123` | Mirpur Plaza ONLY |
| **Cashier 3** | `cashier3` | `cashier123` | Uttara Residency ONLY |
| **Cashier 4** | `cashier4` | `cashier123` | Gulshan Commercial ONLY |

## Key Business Rules Implemented

- **Separate Property Accounts + Centralized Admin Dashboard**: Switch seamlessly between Combined view and individual properties; Cashiers are strictly isolated to their assigned property (`HTTP 403` enforced on backend).
- **Exact Payment Allocation Rule**: Current month's rent is settled FIRST, then previous months' outstanding dues. No advance rent is created; any excess payment is automatically transferred to the tenant's Security Deposit ledger.
- **Security Deposit Isolation**: Maintained in a separate ledger, never counted as rental income, never auto-deducted for dues, and only Super Admin can issue refunds.
- **Thermal POS Receipts (58mm & 80mm)**: Strictly displays **zero monetary figures** anywhere on the receipt. Reprints keep the exact original receipt number, create no new payment, and log every print/reprint in the audit history.
- **Electricity Billing (All 4 Modes)**: Included in Rent, Fixed Monthly Bill, Meter Reading (`Units = Current - Previous`, `Bill = Units × Rate`), and No Charge — with immutable historical records.
- **Discounts**: Recorded separately, visually highlighted in yellow, never overwrite original rent, and reported separately.
- **No Permanent Deletion**: Tenants become `INACTIVE` on move-out, payments use `REVERSED`/`ADJUSTED` entries, daily cash closings use audited corrections, and every action is recorded in the immutable Audit Log.
- **Backup & Recovery**: Automated daily verified SQLite backups (`VACUUM INTO` + `PRAGMA integrity_check` + SHA-256 checksum) with cloud sync directory mirror, manual backup, download, restore (with automatic pre-restore safety snapshot), and failure alert banner.
