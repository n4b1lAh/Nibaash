export type UserRole = 'ADMIN' | 'CASHIER';
export type ElectricityMode = 'INCLUDED' | 'FIXED' | 'METER' | 'NONE';
export type PaymentMethod = 'CASH' | 'BKASH';
export type VisualStatus = 'GREEN' | 'BLUE' | 'RED' | 'GREY';

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
  assignedPropertyId: number | null;
  assignedPropertyName: string | null;
}

export interface PropertyItem {
  id: number;
  name: string;
  address: string;
  description: string;
  is_active: number;
  total_units?: number;
  occupied_units?: number;
  vacant_units?: number;
  assigned_cashiers?: string | null;
}

export interface UnitItem {
  id: number;
  property_id: number;
  property_name: string;
  unit_number: string;
  unit_type: 'RESIDENTIAL' | 'COMMERCIAL';
  floor: string;
  monthly_rent: number;
  electricity_mode: ElectricityMode;
  fixed_electricity_amount: number;
  meter_rate_per_unit: number;
  last_meter_reading: number;
  occupancy_status: 'OCCUPIED' | 'VACANT';
  current_tenant_id: number | null;
  tenant_name: string | null;
  tenant_mobile: string | null;
  tenant_move_in_date: string | null;
  tenant_monthly_rent: number | null;
  visualStatus: VisualStatus;
  isOverdue: boolean;
  isWithinGracePeriod: boolean;
  currentMonthDue: number;
  previousMonthsDue: number;
  totalOutstanding: number;
  currentMonthBillStatus: 'PAID' | 'PARTIAL' | 'UNPAID' | null;
  securityDepositBalance: number;
}

export interface PosReceiptData {
  paymentId: number;
  receiptNumber: string;
  propertyName: string;
  propertyAddress: string;
  unitNumber: string;
  unitType: string;
  tenantName: string;
  paymentDate: string;
  paymentTime: string;
  paidMonths: Array<{ billingMonth: string; status: 'PAID' | 'PARTIAL' }>;
  paymentStatus: 'PAID' | 'PARTIAL';
  remarks: string;
  recordStatus: string;
  printCount: number;
  printLogs: Array<{
    id: number;
    print_type: string;
    paper_size: string;
    printed_by_name: string;
    printed_at: string;
  }>;
}

export interface AllocationPreview {
  tenantId: number;
  amountReceived: number;
  currentMonth: string;
  allocations: Array<{
    monthlyBillId: number;
    billingMonth: string;
    isCurrentMonth: boolean;
    currentRemaining: number;
    allocatedAmount: number;
    billStatusAfter: 'PAID' | 'PARTIAL';
    remainingAfter: number;
  }>;
  totalAllocatedToBills: number;
  excessToSecurityDeposit: number;
}
