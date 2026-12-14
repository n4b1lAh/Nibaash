import bcrypt from 'bcryptjs';
import { AppDatabase, getBangladeshDateTime } from './database.js';
import { initializeSchema } from './schema.js';
import { encryptPasswordForAdmin } from '../middleware/auth.js';
import {
  addSecurityDeposit,
  applyDiscountToBill,
  changeTenantRent,
  collectPayment,
  ensureMonthlyBillForTenant,
  logReceiptPrint,
  setMonthlyElectricityBill,
} from '../services/accounting.js';
import { AuditActor } from '../services/audit.js';
import { createDatabaseBackup } from '../services/backup.js';

function getPreviousMonth(yyyyMm: string, monthsBack: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function seedDatabaseIfEmpty(db: AppDatabase): boolean {
  const existingUsers = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users`);
  if ((existingUsers?.cnt ?? 0) > 0) {
    return false;
  }

  const dt = getBangladeshDateTime();
  const currentMonth = dt.month;
  const prevMonth1 = getPreviousMonth(currentMonth, 1);
  const prevMonth2 = getPreviousMonth(currentMonth, 2);

  // 1. Create 4 Properties
  const propData = [
    {
      name: 'ধানমন্ডি হাউস (Dhanmondi Heights)',
      address: 'House 14, Road 6, Dhanmondi, Dhaka-1205',
      description: '6-story residential & ground-floor commercial building',
    },
    {
      name: 'মিরপুর প্লাজা (Mirpur Plaza)',
      address: 'Plot 22, Section 10, Mirpur, Dhaka-1216',
      description: 'Commercial shops & family apartments',
    },
    {
      name: 'উত্তরা ভিলা (Uttara Residency)',
      address: 'House 8, Road 12, Sector 7, Uttara, Dhaka-1230',
      description: 'Residential flats & pharmacy shop',
    },
    {
      name: 'গুলশান মার্কেট (Gulshan Commercial)',
      address: 'Road 45, Gulshan-2, Dhaka-1212',
      description: 'Prime commercial shops and office suites',
    },
  ];

  const propIds: number[] = [];
  for (const p of propData) {
    const r = db.run(
      `INSERT INTO properties (name, address, description, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
      p.name,
      p.address,
      p.description,
      dt.iso,
      dt.iso
    );
    propIds.push(r.lastInsertRowid);
  }

  // 2. Create Admin + 4 Property-Specific Cashiers
  const defaultAdminPlain =
    process.env.ADMIN_DEFAULT_PASSWORD && process.env.ADMIN_DEFAULT_PASSWORD.trim().length >= 4
      ? process.env.ADMIN_DEFAULT_PASSWORD.trim()
      : 'admin@123#';
  const adminPass = bcrypt.hashSync(defaultAdminPlain, 10);
  const adminEnc = encryptPasswordForAdmin(defaultAdminPlain);
  const cashierPass = bcrypt.hashSync('cashier123', 10);
  const cashierEnc = encryptPasswordForAdmin('cashier123');

  const adminId = db.run(
    `INSERT INTO users (username, password_hash, password_encrypted, full_name, role, assigned_property_id, phone, is_active, created_at, updated_at)
     VALUES ('admin', ?, ?, 'মালিক / Admin', 'ADMIN', NULL, '', 1, ?, ?)`,
    adminPass,
    adminEnc,
    dt.iso,
    dt.iso
  ).lastInsertRowid;

  const cashierUsers = [
    { username: 'cashier1', name: 'রহিম মিয়া (Rahim)', propIdx: 0 },
    { username: 'cashier2', name: 'করিম উদ্দিন (Karim)', propIdx: 1 },
    { username: 'cashier3', name: 'সালাম শেখ (Salam)', propIdx: 2 },
    { username: 'cashier4', name: 'জামাল হোসেন (Jamal)', propIdx: 3 },
  ];

  const cashierIds: number[] = [];
  for (const c of cashierUsers) {
    const id = db.run(
      `INSERT INTO users (username, password_hash, password_encrypted, full_name, role, assigned_property_id, phone, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'CASHIER', ?, '', 1, ?, ?)`,
      c.username,
      cashierPass,
      cashierEnc,
      c.name,
      propIds[c.propIdx],
      dt.iso,
      dt.iso
    ).lastInsertRowid;
    cashierIds.push(id);
  }

  const adminActor: AuditActor = { id: adminId, fullName: 'মালিক / Admin', role: 'ADMIN' };
  const cashier1Actor: AuditActor = {
    id: cashierIds[0],
    fullName: 'রহিম মিয়া (Rahim)',
    role: 'CASHIER',
  };
  const cashier2Actor: AuditActor = {
    id: cashierIds[1],
    fullName: 'করিম উদ্দিন (Karim)',
    role: 'CASHIER',
  };

  // 3. Create Units (Rooms & Commercial Shops) across the 4 properties
  const unitDefs = [
    // Property 1: Dhanmondi Heights (6 units: 4 residential, 2 shops)
    { propIdx: 0, num: 'Shop-G1', type: 'COMMERCIAL', floor: 'Ground', rent: 25000, elec: 'METER', fixed: 0, rate: 12, meter: 1450 },
    { propIdx: 0, num: 'Shop-G2', type: 'COMMERCIAL', floor: 'Ground', rent: 20000, elec: 'FIXED', fixed: 1500, rate: 0, meter: 0 },
    { propIdx: 0, num: 'Flat-2A', type: 'RESIDENTIAL', floor: '2nd', rent: 15000, elec: 'METER', fixed: 0, rate: 10, meter: 820 },
    { propIdx: 0, num: 'Flat-2B', type: 'RESIDENTIAL', floor: '2nd', rent: 14000, elec: 'INCLUDED', fixed: 0, rate: 0, meter: 0 },
    { propIdx: 0, num: 'Flat-3A', type: 'RESIDENTIAL', floor: '3rd', rent: 16000, elec: 'FIXED', fixed: 1200, rate: 0, meter: 0 },
    { propIdx: 0, num: 'Flat-3B', type: 'RESIDENTIAL', floor: '3rd', rent: 13500, elec: 'NONE', fixed: 0, rate: 0, meter: 0 }, // Vacant!
    // Property 2: Mirpur Plaza (4 units)
    { propIdx: 1, num: 'Shop-01', type: 'COMMERCIAL', floor: 'Ground', rent: 18000, elec: 'METER', fixed: 0, rate: 11, meter: 500 },
    { propIdx: 1, num: 'Shop-02', type: 'COMMERCIAL', floor: 'Ground', rent: 15000, elec: 'FIXED', fixed: 1000, rate: 0, meter: 0 },
    { propIdx: 1, num: 'Room-101', type: 'RESIDENTIAL', floor: '1st', rent: 10000, elec: 'INCLUDED', fixed: 0, rate: 0, meter: 0 },
    { propIdx: 1, num: 'Room-102', type: 'RESIDENTIAL', floor: '1st', rent: 9500, elec: 'NONE', fixed: 0, rate: 0, meter: 0 }, // Vacant
    // Property 3: Uttara Residency (3 units)
    { propIdx: 2, num: 'Shop-A', type: 'COMMERCIAL', floor: 'Ground', rent: 22000, elec: 'METER', fixed: 0, rate: 12, meter: 1100 },
    { propIdx: 2, num: 'Flat-1A', type: 'RESIDENTIAL', floor: '1st', rent: 18000, elec: 'FIXED', fixed: 1400, rate: 0, meter: 0 },
    { propIdx: 2, num: 'Flat-1B', type: 'RESIDENTIAL', floor: '1st', rent: 17000, elec: 'INCLUDED', fixed: 0, rate: 0, meter: 0 },
    // Property 4: Gulshan Commercial (3 units)
    { propIdx: 3, num: 'Suite-101', type: 'COMMERCIAL', floor: '1st', rent: 45000, elec: 'METER', fixed: 0, rate: 14, meter: 2300 },
    { propIdx: 3, num: 'Suite-102', type: 'COMMERCIAL', floor: '1st', rent: 40000, elec: 'FIXED', fixed: 3000, rate: 0, meter: 0 },
    { propIdx: 3, num: 'Shop-G1', type: 'COMMERCIAL', floor: 'Ground', rent: 35000, elec: 'NONE', fixed: 0, rate: 0, meter: 0 }, // Vacant
  ] as const;

  const unitIds: number[] = [];
  for (const u of unitDefs) {
    const id = db.run(
      `INSERT INTO units (
        property_id, unit_number, unit_type, floor, monthly_rent,
        electricity_mode, fixed_electricity_amount, meter_rate_per_unit, last_meter_reading,
        occupancy_status, current_tenant_id, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'VACANT', NULL, 1, ?, ?)`,
      propIds[u.propIdx],
      u.num,
      u.type,
      u.floor,
      u.rent,
      u.elec,
      u.fixed,
      u.rate,
      u.meter,
      dt.iso,
      dt.iso
    ).lastInsertRowid;
    unitIds.push(id);
  }

  // Helper to register an active tenant & occupy the unit
  const addTenant = (
    unitIdx: number,
    name: string,
    mobile: string,
    moveInDate: string,
    rent: number,
    deposit: number,
    fatherName = '',
    nid = '',
    address = ''
  ): number => {
    const u = unitDefs[unitIdx];
    const tId = db.run(
      `INSERT INTO tenants (
        property_id, unit_id, name, mobile, move_in_date, move_out_date, monthly_rent,
        father_or_husband_name, nid_number, permanent_address,
        electricity_mode, fixed_electricity_amount, meter_rate_per_unit,
        status, notes, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', '', ?, ?, ?)`,
      propIds[u.propIdx],
      unitIds[unitIdx],
      name,
      mobile,
      moveInDate,
      rent,
      fatherName,
      nid,
      address,
      u.elec,
      u.fixed,
      u.rate,
      adminId,
      dt.iso,
      dt.iso
    ).lastInsertRowid;

    db.run(
      `UPDATE units SET occupancy_status = 'OCCUPIED', current_tenant_id = ?, monthly_rent = ?, updated_at = ? WHERE id = ?`,
      tId,
      rent,
      dt.iso,
      unitIds[unitIdx]
    );

    if (deposit > 0) {
      addSecurityDeposit(
        db,
        {
          tenantId: tId,
          amount: deposit,
          transactionType: 'OPENING',
          paymentMethod: 'CASH',
          notes: 'Opening Security Deposit',
        },
        adminActor
      );
    }
    return tId;
  };

  // Seed a historical moved-out tenant on Flat-3B (unitIdx 5) to showcase Vacancy History!
  const oldTenantId = db.run(
    `INSERT INTO tenants (
      property_id, unit_id, name, mobile, move_in_date, move_out_date, monthly_rent,
      father_or_husband_name, nid_number, permanent_address,
      electricity_mode, fixed_electricity_amount, meter_rate_per_unit,
      status, notes, created_by, created_at, updated_at
    ) VALUES (?, ?, 'আব্দুল হাকিম (Previous)', '01819-555444', '2025-03-01', '${prevMonth1}-28', 13500, 'মোঃ রফিক', '1988269123456', 'Cumilla', 'NONE', 0, 0, 'INACTIVE', 'Moved out cleanly', ?, ?, ?)`,
    propIds[0],
    unitIds[5],
    adminId,
    dt.iso,
    dt.iso
  ).lastInsertRowid;

  db.run(
    `INSERT INTO vacancy_history (property_id, unit_id, previous_tenant_id, move_out_date, new_tenant_id, move_in_date, vacancy_days, created_at, updated_at)
     VALUES (?, ?, ?, '${prevMonth1}-28', NULL, NULL, NULL, ?, ?)`,
    propIds[0],
    unitIds[5],
    oldTenantId,
    dt.iso,
    dt.iso
  );

  // Add active tenants demonstrating Green (Paid), Blue (Partial + Overdue Warning), Red (Unpaid Overdue), Discounts, Meter Electricity, Multi-month dues!
  const tShopG1 = addTenant(0, 'হাজী ট্রেডার্স (Haji Traders)', '01711-223344', `${prevMonth2}-01`, 25000, 50000, 'হাজী সোলায়মান', '1979123456789', 'Old Dhaka');
  const tShopG2 = addTenant(1, 'বিসমিল্লাহ ফার্মেসি (Bismillah Pharmacy)', '01812-334455', `${prevMonth2}-01`, 20000, 40000, 'আব্দুর রহমান', '1985234567890', 'Barishal');
  const tFlat2A = addTenant(2, 'মোঃ কামরুল ইসলাম (Kamrul Islam)', '01913-445566', `${prevMonth2}-01`, 15000, 30000, 'নজরুল ইসলাম', '1990345678901', 'Rajshahi');
  const tFlat2B = addTenant(3, 'নাসরিন আক্তার (Nasrin Akter)', '01714-556677', `${prevMonth2}-01`, 14000, 28000, 'স্বামী: তানভীর আহমেদ', '1992456789012', 'Bogura');
  const tFlat3A = addTenant(4, 'সাইফুল ইসলাম (Saiful Islam)', '01615-667788', `${prevMonth1}-15`, 16000, 20000, 'আলী আকবর', '1987567890123', 'Sylhet');

  const tMirpur1 = addTenant(6, 'মদিনা হার্ডওয়্যার (Madina Hardware)', '01716-778899', `${prevMonth2}-01`, 18000, 36000);
  const tMirpur2 = addTenant(7, 'নিউ ফ্যাশন হাউস (New Fashion)', '01817-889900', `${prevMonth1}-01`, 15000, 25000);
  const tMirpur3 = addTenant(8, 'রাশেদা বেগম (Rasheda Begum)', '01918-990011', `${prevMonth2}-01`, 10000, 15000);

  const tUttara1 = addTenant(10, 'গ্রীন লাইফ ডায়াগনস্টিক', '01720-112233', `${prevMonth2}-01`, 22000, 44000);
  const tUttara2 = addTenant(11, 'তাহমিনা সুলতানা (Tahmina)', '01721-223344', `${prevMonth1}-01`, 18000, 36000);
  const tUttara3 = addTenant(12, 'মাহমুদুল হাসান (Mahmudul)', '01722-334455', `${prevMonth1}-01`, 17000, 34000);

  const tGulshan1 = addTenant(13, 'এপেক্স কনসালটেন্সি (Apex)', '01730-445566', `${prevMonth2}-01`, 45000, 100000);
  const tGulshan2 = addTenant(14, 'ডিজিটাল টেক সলিউশন', '01731-556677', `${prevMonth1}-01`, 40000, 80000);

  // Generate bills for prevMonth1 & currentMonth for all active tenants
  const allActiveTenants = [
    tShopG1, tShopG2, tFlat2A, tFlat2B, tFlat3A,
    tMirpur1, tMirpur2, tMirpur3,
    tUttara1, tUttara2, tUttara3,
    tGulshan1, tGulshan2,
  ];

  for (const tid of allActiveTenants) {
    ensureMonthlyBillForTenant(db, tid, prevMonth1, adminActor);
    ensureMonthlyBillForTenant(db, tid, currentMonth, adminActor);
  }

  // Enter meter readings for Meter-based units in currentMonth
  const shopG1CurrBill = db.get<{ id: number }>(
    `SELECT id FROM monthly_bills WHERE tenant_id = ? AND billing_month = ?`,
    tShopG1,
    currentMonth
  )!;
  setMonthlyElectricityBill(
    db,
    {
      monthlyBillId: shopG1CurrBill.id,
      billingMode: 'METER',
      previousReading: 1450,
      currentReading: 1600,
      ratePerUnit: 12,
      notes: 'Monthly meter reading',
    },
    cashier1Actor
  );

  const flat2ACurrBill = db.get<{ id: number }>(
    `SELECT id FROM monthly_bills WHERE tenant_id = ? AND billing_month = ?`,
    tFlat2A,
    currentMonth
  )!;
  setMonthlyElectricityBill(
    db,
    {
      monthlyBillId: flat2ACurrBill.id,
      billingMode: 'METER',
      previousReading: 820,
      currentReading: 940,
      ratePerUnit: 10,
      notes: 'Monthly meter reading',
    },
    cashier1Actor
  );

  // Apply a special discount (BDT 1,000) to Flat-2A current month bill (Yellow highlight showcase!)
  applyDiscountToBill(
    db,
    {
      monthlyBillId: flat2ACurrBill.id,
      amount: 1000,
      reason: 'Owner approved minor repair goodwill discount',
    },
    adminActor
  );

  // Record historical rent change on Flat-2B effective next/current month showcase
  changeTenantRent(
    db,
    {
      tenantId: tFlat2B,
      newRent: 14500,
      effectiveMonth: currentMonth,
      reason: 'Annual rent revision',
    },
    adminActor
  );

  // Payments to produce a realistic mix of GREEN (Paid), BLUE (Partial + Overdue), RED (Unpaid):
  // 1. Shop-G1: Paid previous month + current month in FULL -> GREEN
  const p1 = collectPayment(
    db,
    {
      tenantId: tShopG1,
      amountReceived: 25000 + 25000 + 1800, // prev 25k + curr 26.8k
      paymentMethod: 'CASH',
      remarks: 'Full payment received',
    },
    cashier1Actor
  );
  logReceiptPrint(db, Number((p1.payment as Record<string, unknown>).id), '80mm', cashier1Actor);

  // 2. Shop-G2: Paid previous month, PARTIAL payment for current month -> BLUE (with overdue warning if past 10th)
  collectPayment(
    db,
    {
      tenantId: tShopG2,
      amountReceived: 21500,
      paymentMethod: 'BKASH',
      bkashNumber: '01812-334455',
      bkashTrxId: 'BKS982341A',
      remarks: 'Previous month cleared',
      currentMonthOverride: prevMonth1,
    },
    cashier1Actor
  );
  collectPayment(
    db,
    {
      tenantId: tShopG2,
      amountReceived: 10000,
      paymentMethod: 'CASH',
      remarks: 'Partial payment for this month',
    },
    cashier1Actor
  );

  // 3. Flat-2A: Paid 10,000 in prevMonth1 (leaving 5,000 previous due!), paid 10,000 in currentMonth -> BLUE + overdue!
  collectPayment(
    db,
    {
      tenantId: tFlat2A,
      amountReceived: 10000,
      paymentMethod: 'CASH',
      currentMonthOverride: prevMonth1,
      remarks: 'Partial payment last month',
    },
    cashier1Actor
  );
  collectPayment(
    db,
    {
      tenantId: tFlat2A,
      amountReceived: 10000,
      paymentMethod: 'BKASH',
      bkashNumber: '01913-445566',
      bkashTrxId: 'BKS774512Z',
      remarks: 'Partial payment current month',
    },
    adminActor
  );

  // 4. Flat-2B: Fully Paid -> GREEN
  collectPayment(
    db,
    {
      tenantId: tFlat2B,
      amountReceived: 14000,
      paymentMethod: 'CASH',
      currentMonthOverride: prevMonth1,
    },
    cashier1Actor
  );
  collectPayment(
    db,
    {
      tenantId: tFlat2B,
      amountReceived: 14500,
      paymentMethod: 'CASH',
      remarks: 'Paid on time',
    },
    cashier1Actor
  );

  // 5. Flat-3A: UNPAID -> RED (Overdue showcase!)
  // (No payments entered)

  // 6. Mirpur Plaza payments
  collectPayment(
    db,
    {
      tenantId: tMirpur1,
      amountReceived: 36000,
      paymentMethod: 'CASH',
      remarks: 'Both months cleared',
    },
    cashier2Actor
  );
  collectPayment(
    db,
    {
      tenantId: tMirpur2,
      amountReceived: 16000,
      paymentMethod: 'BKASH',
      bkashNumber: '01817-889900',
      bkashTrxId: 'BKS551109M',
      currentMonthOverride: prevMonth1,
    },
    cashier2Actor
  );
  collectPayment(
    db,
    {
      tenantId: tMirpur3,
      amountReceived: 20000,
      paymentMethod: 'CASH',
      remarks: 'Cleared',
    },
    cashier2Actor
  );

  // 7. Uttara & Gulshan payments
  collectPayment(
    db,
    {
      tenantId: tUttara1,
      amountReceived: 44000,
      paymentMethod: 'CASH',
      remarks: 'Paid in full',
    },
    adminActor
  );
  collectPayment(
    db,
    {
      tenantId: tUttara2,
      amountReceived: 19400,
      paymentMethod: 'BKASH',
      bkashNumber: '01721-223344',
      bkashTrxId: 'BKS448822U',
      currentMonthOverride: prevMonth1,
    },
    adminActor
  );
  collectPayment(
    db,
    {
      tenantId: tGulshan1,
      amountReceived: 90000,
      paymentMethod: 'CASH',
      remarks: 'Paid by Admin entry',
    },
    adminActor
  );

  // 8. Seed Expenses (Including dedicated Salary Expenses!)
  const expenseSeeds = [
    { propIdx: 0, cat: 'SALARY', staff: 'মোঃ জাকির (Security Guard)', desc: 'Monthly security guard salary', amt: 12000 },
    { propIdx: 0, cat: 'SALARY', staff: 'রহিম মিয়া (Caretaker/Cashier)', desc: 'Monthly caretaker salary', amt: 15000 },
    { propIdx: 0, cat: 'PLUMBING', staff: '', desc: 'Water pump valve & pipe repair', amt: 3500 },
    { propIdx: 1, cat: 'SALARY', staff: 'করিম উদ্দিন (Cashier)', desc: 'Monthly cashier salary', amt: 14000 },
    { propIdx: 1, cat: 'CLEANING', staff: '', desc: 'Staircase and rooftop cleaning', amt: 2200 },
    { propIdx: 2, cat: 'MAINTENANCE', staff: '', desc: 'Generator servicing and engine oil', amt: 4800 },
    { propIdx: 3, cat: 'REPAIR', staff: '', desc: 'Main lobby glass door hinge replacement', amt: 6500 },
  ];
  for (const ex of expenseSeeds) {
    db.run(
      `INSERT INTO expenses (
        property_id, category, description, staff_name, amount,
        expense_date, expense_time, status, entered_by, entered_by_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`,
      propIds[ex.propIdx],
      ex.cat,
      ex.desc,
      ex.staff,
      ex.amt,
      dt.date,
      dt.time,
      adminId,
      adminActor.fullName,
      dt.iso,
      dt.iso
    );
  }

  // 9. Create an initial verified backup so Admin sees healthy backup status immediately
  createDatabaseBackup(db, 'AUTO', { id: null, fullName: 'System', role: 'SYSTEM' });

  return true;
}

/**
 * If ADMIN_DEFAULT_PASSWORD is set in the hosting environment (e.g. Render Environment tab),
 * ensures the primary `admin` account uses that password on startup without exposing it in GitHub.
 */
export function syncAdminPasswordFromEnv(db: AppDatabase): void {
  const envPass = process.env.ADMIN_DEFAULT_PASSWORD?.trim();
  if (!envPass || envPass.length < 4) return;

  const admin = db.get<{ id: number; password_hash: string }>(
    `SELECT id, password_hash FROM users WHERE username = 'admin' LIMIT 1`
  );
  if (!admin) return;
  if (bcrypt.compareSync(envPass, admin.password_hash)) return;

  const dt = getBangladeshDateTime();
  db.run(
    `UPDATE users SET password_hash = ?, password_encrypted = ?, is_active = 1, updated_at = ? WHERE id = ?`,
    bcrypt.hashSync(envPass, 10),
    encryptPasswordForAdmin(envPass),
    dt.iso,
    admin.id
  );
}

// Allow running directly via `npm run seed`
const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('seed.ts') || process.argv[1].endsWith('seed.js'));

if (isDirectRun) {
  const db = new AppDatabase();
  initializeSchema(db);
  const seeded = seedDatabaseIfEmpty(db);
  console.log(seeded ? 'Seeded Vaara database successfully.' : 'Database already contains data.');
  db.close();
}
