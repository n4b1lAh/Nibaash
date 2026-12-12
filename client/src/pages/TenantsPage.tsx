import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  Edit3,
  FileText,
  IdCard,
  MapPin,
  Phone,
  Printer,
  Search,
  User,
  UserMinus,
  UserPlus,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { ElectricityMode, PosReceiptData, UnitItem } from '../types';
import {
  formatBDT,
  formatDateStr,
  formatMonthLabel,
  getBdMobileError,
  getCurrentMonthDhaka,
  getTodayDhaka,
  normalizeBdMobile,
  sanitizeBdPhoneInput,
} from '../utils/format';
import { CollectPaymentModal } from '../components/CollectPaymentModal';
import { PosReceiptModal } from '../components/PosReceiptModal';
import { LoadingIndicator } from '../components/LoadingIndicator';
import { DateInput } from '../components/DateInput';
import { exportStatementPdf } from '../utils/export';

interface TenantListItem {
  id: number;
  property_id: number;
  property_name: string;
  unit_id: number;
  unit_number: string;
  unit_type: string;
  name: string;
  mobile: string;
  move_in_date: string;
  move_out_date: string | null;
  monthly_rent: number;
  father_or_husband_name: string;
  nid_number: string;
  permanent_address: string;
  electricity_mode: ElectricityMode;
  fixed_electricity_amount: number;
  meter_rate_per_unit: number;
  status: 'ACTIVE' | 'INACTIVE';
  notes?: string;
  total_due: number;
  previous_due: number;
  security_deposit_balance: number;
  last_payment_date: string | null;
}

interface TenantLedgerData {
  tenant: TenantListItem;
  summary: {
    currentMonth: string;
    currentMonthDue: number;
    previousMonthsDue: number;
    totalOutstanding: number;
    overdueMonthsCount: number;
    lastPaymentDate: string | null;
    securityDepositBalance: number;
  };
  bills: Array<{
    id: number;
    billing_month: string;
    base_rent: number;
    electricity_amount: number;
    discount_amount: number;
    total_payable: number;
    amount_paid: number;
    remaining_amount: number;
    status: string;
    isOverdue: boolean;
  }>;
  electricityBills?: Array<{
    id: number;
    billing_month: string;
    billing_mode: ElectricityMode;
    previous_reading: number | null;
    current_reading: number | null;
    units_consumed: number | null;
    rate_per_unit: number | null;
    total_bill: number;
    entered_by_name: string;
    entered_at: string;
    notes: string;
  }>;
  payments: Array<{
    id: number;
    receipt_number: string;
    payment_date: string;
    payment_time: string;
    amount_received: number;
    payment_method: string;
    entered_by_name: string;
    entered_by_role: string;
    status: string;
    excess_to_deposit: number;
  }>;
  rentChanges: Array<{
    id: number;
    old_rent: number;
    new_rent: number;
    effective_month: string;
    reason: string;
    changed_by_name: string;
    changed_at: string;
  }>;
}

export function TenantsPage() {
  const { user, selectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tenants, setTenants] = useState<TenantListItem[]>([]);
  const [vacantUnits, setVacantUnits] = useState<UnitItem[]>([]);
  const [statusTab, setStatusTab] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedLedger, setSelectedLedger] = useState<TenantLedgerData | null>(null);
  const [showEditInfoModal, setShowEditInfoModal] = useState(false);
  const [showRentChangeModal, setShowRentChangeModal] = useState(false);
  const [showMoveOutModal, setShowMoveOutModal] = useState(false);
  const [showCollectModal, setShowCollectModal] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<PosReceiptData | null>(null);
  const [copiedElecHistory, setCopiedElecHistory] = useState(false);
  const [exportingPdf, setExportingPdf] = useState<'RENT' | 'ELEC' | null>(null);

  // Edit Tenant Info State
  const [editName, setEditName] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editFather, setEditFather] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editElecMode, setEditElecMode] = useState<ElectricityMode>('NONE');
  const [editFixedElec, setEditFixedElec] = useState('0');
  const [editMeterRate, setEditMeterRate] = useState('10');
  const [editNotes, setEditNotes] = useState('');

  // Add Tenant Form State
  const [formUnitId, setFormUnitId] = useState('');
  const [formName, setFormName] = useState('');
  const [formMobile, setFormMobile] = useState('');
  const [formMoveIn, setFormMoveIn] = useState(getTodayDhaka());
  const [formRent, setFormRent] = useState('');
  const [formFather, setFormFather] = useState('');
  const [formNid, setFormNid] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formElecMode, setFormElecMode] = useState<ElectricityMode>('NONE');
  const [formFixedElec, setFormFixedElec] = useState('0');
  const [formMeterRate, setFormMeterRate] = useState('10');
  const [formDeposit, setFormDeposit] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Rent Change State
  const [newRentVal, setNewRentVal] = useState('');
  const [effectiveMonth, setEffectiveMonth] = useState(getCurrentMonthDhaka());
  const [rentReason, setRentReason] = useState('');

  // Move Out State (+ Optional Security Deposit Clear / Partial Refund / Add)
  const [moveOutDate, setMoveOutDate] = useState(getTodayDhaka());
  const [moveOutNotes, setMoveOutNotes] = useState('');
  const [moveOutDepositAction, setMoveOutDepositAction] = useState<'NONE' | 'REFUND' | 'ADD'>('NONE');
  const [moveOutDepositAmount, setMoveOutDepositAmount] = useState('');
  const [moveOutDepositMethod, setMoveOutDepositMethod] = useState<'CASH' | 'BKASH'>('CASH');
  const [moveOutBkashNum, setMoveOutBkashNum] = useState('');
  const [moveOutBkashTrx, setMoveOutBkashTrx] = useState('');

  const loadTenants = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedPropertyId !== 'ALL') params.set('propertyId', String(selectedPropertyId));
      params.set('status', statusTab);
      if (search.trim()) params.set('search', search.trim());

      const [tRes, uRes] = await Promise.all([
        apiRequest<{ tenants: TenantListItem[] }>(`/tenants?${params.toString()}`),
        apiRequest<{ units: UnitItem[] }>(
          `/units${selectedPropertyId !== 'ALL' ? `?propertyId=${selectedPropertyId}` : ''}`
        ),
      ]);
      setTenants(tRes.tenants);
      setVacantUnits(uRes.units.filter((u) => u.occupancy_status === 'VACANT'));
    } finally {
      setLoading(false);
    }
  }, [selectedPropertyId, statusTab, search]);

  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  const openLedger = useCallback(async (tenantId: number) => {
    try {
      const data = await apiRequest<TenantLedgerData>(`/tenants/${tenantId}/ledger`);
      setSelectedLedger(data);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load tenant');
    }
  }, []);

  // Handle query params from Dashboard UnitCard
  useEffect(() => {
    const action = searchParams.get('action');
    const unitIdParam = searchParams.get('unitId');
    const tenantIdParam = searchParams.get('tenantId');

    if (action === 'new') {
      setShowAddModal(true);
      if (unitIdParam) {
        setFormUnitId(unitIdParam);
        const found = vacantUnits.find((u) => String(u.id) === unitIdParam);
        if (found) {
          setFormRent(String(found.monthly_rent));
          setFormElecMode(found.electricity_mode);
          setFormFixedElec(String(found.fixed_electricity_amount));
          setFormMeterRate(String(found.meter_rate_per_unit || 10));
        }
      }
      setSearchParams({}, { replace: true });
    } else if (tenantIdParam) {
      openLedger(Number(tenantIdParam));
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, vacantUnits, openLedger, setSearchParams]);

  const handleSelectUnit = (unitId: string) => {
    setFormUnitId(unitId);
    const u = vacantUnits.find((x) => String(x.id) === unitId);
    if (u) {
      setFormRent(String(u.monthly_rent));
      setFormElecMode(u.electricity_mode);
      setFormFixedElec(String(u.fixed_electricity_amount));
      setFormMeterRate(String(u.meter_rate_per_unit || 10));
    }
  };

  const handleAddTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const validMobile = normalizeBdMobile(formMobile);
    if (!validMobile) {
      setFormError(getBdMobileError(lang));
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/tenants', {
        method: 'POST',
        body: JSON.stringify({
          unitId: Number(formUnitId),
          name: formName.trim(),
          mobile: validMobile,
          moveInDate: formMoveIn,
          monthlyRent: Number(formRent),
          fatherOrHusbandName: formFather.trim(),
          nidNumber: formNid.trim(),
          permanentAddress: formAddress.trim(),
          electricityMode: formElecMode,
          fixedElectricityAmount: Number(formFixedElec || 0),
          meterRatePerUnit: Number(formMeterRate || 0),
          openingSecurityDeposit: formDeposit ? Number(formDeposit) : 0,
        }),
      });
      setShowAddModal(false);
      setFormName('');
      setFormMobile('');
      setFormFather('');
      setFormNid('');
      setFormAddress('');
      setFormDeposit('');
      setFormUnitId('');
      await loadTenants();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to register tenant');
    } finally {
      setSaving(false);
    }
  };

  const openEditInfoModal = (ten: TenantListItem) => {
    setEditName(ten.name || '');
    setEditMobile(ten.mobile || '');
    setEditFather(ten.father_or_husband_name || '');
    setEditNid(ten.nid_number || '');
    setEditAddress(ten.permanent_address || '');
    setEditElecMode(ten.electricity_mode || 'NONE');
    setEditFixedElec(String(ten.fixed_electricity_amount ?? 0));
    setEditMeterRate(String(ten.meter_rate_per_unit ?? 10));
    setEditNotes(ten.notes || '');
    setShowEditInfoModal(true);
  };

  const handleSaveTenantInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLedger) return;
    const validMobile = normalizeBdMobile(editMobile);
    if (!validMobile) {
      alert(getBdMobileError(lang));
      return;
    }
    try {
      await apiRequest(`/tenants/${selectedLedger.tenant.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editName.trim(),
          mobile: validMobile,
          fatherOrHusbandName: editFather.trim(),
          nidNumber: editNid.trim(),
          permanentAddress: editAddress.trim(),
          electricityMode: editElecMode,
          fixedElectricityAmount: Number(editFixedElec || 0),
          meterRatePerUnit: Number(editMeterRate || 0),
          notes: editNotes.trim(),
        }),
      });
      setShowEditInfoModal(false);
      await openLedger(selectedLedger.tenant.id);
      await loadTenants();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update tenant information');
    }
  };

  const handleRentChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLedger) return;
    try {
      await apiRequest('/billing/rent-change', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: selectedLedger.tenant.id,
          newRent: Number(newRentVal),
          effectiveMonth,
          reason: rentReason.trim(),
        }),
      });
      setShowRentChangeModal(false);
      setRentReason('');
      await openLedger(selectedLedger.tenant.id);
      await loadTenants();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to change rent');
    }
  };

  const handleMoveOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLedger) return;
    let validBkashNum: string | undefined = undefined;
    if (moveOutDepositAction !== 'NONE' && moveOutDepositMethod === 'BKASH') {
      const normalized = normalizeBdMobile(moveOutBkashNum);
      if (!normalized) {
        alert(getBdMobileError(lang));
        return;
      }
      validBkashNum = normalized;
    }
    try {
      await apiRequest(`/tenants/${selectedLedger.tenant.id}/move-out`, {
        method: 'POST',
        body: JSON.stringify({
          moveOutDate,
          notes: moveOutNotes.trim(),
          depositAction: moveOutDepositAction,
          depositAmount:
            moveOutDepositAction !== 'NONE' ? Number(moveOutDepositAmount || 0) : undefined,
          depositPaymentMethod:
            moveOutDepositAction !== 'NONE' ? moveOutDepositMethod : undefined,
          depositBkashNumber: validBkashNum,
          depositBkashTrxId:
            moveOutDepositAction !== 'NONE' && moveOutDepositMethod === 'BKASH'
              ? moveOutBkashTrx.trim()
              : undefined,
        }),
      });
      setShowMoveOutModal(false);
      setMoveOutNotes('');
      setMoveOutDepositAction('NONE');
      setMoveOutDepositAmount('');
      setMoveOutBkashNum('');
      setMoveOutBkashTrx('');
      await openLedger(selectedLedger.tenant.id);
      await loadTenants();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Move-out failed');
    }
  };

  const openReceipt = async (paymentId: number) => {
    try {
      const res = await apiRequest<{ receipt: PosReceiptData }>(`/payments/${paymentId}/receipt`);
      setActiveReceipt(res.receipt);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to load receipt');
    }
  };

  const handleDownloadRentLedgerPdf = async () => {
    if (!selectedLedger) return;
    setExportingPdf('RENT');
    try {
      const ten = selectedLedger.tenant;
      await exportStatementPdf({
        title:
          lang === 'bn'
            ? 'মাস অনুযায়ী ভাড়া ও বকেয়া হিসাব'
            : 'Month-wise Rent & Due Ledger',
        tenantName: ten.name,
        propertyName: ten.property_name,
        unitNumber: ten.unit_number,
        mobile: ten.mobile,
        generatedDate: formatDateStr(getTodayDhaka(), lang),
        summaryItems: [
          { label: t('monthlyRent'), value: formatBDT(ten.monthly_rent, lang) },
          {
            label: t('totalOutstanding'),
            value: formatBDT(selectedLedger.summary.totalOutstanding, lang),
          },
          {
            label: t('currentBalance'),
            value: formatBDT(selectedLedger.summary.securityDepositBalance, lang),
          },
        ],
        columns: [
          { label: lang === 'bn' ? 'মাস' : 'Month', align: 'left' },
          { label: t('originalRent'), align: 'right' },
          { label: lang === 'bn' ? 'বিদ্যুৎ বিল' : 'Electricity', align: 'right' },
          { label: t('discount'), align: 'right' },
          { label: t('netPayable'), align: 'right' },
          { label: t('paid'), align: 'right' },
          { label: t('remaining'), align: 'right' },
          { label: t('status'), align: 'center' },
        ],
        rows: selectedLedger.bills.map((b) => [
          formatMonthLabel(b.billing_month, lang),
          formatBDT(b.base_rent, lang),
          formatBDT(b.electricity_amount, lang),
          b.discount_amount > 0 ? `-${formatBDT(b.discount_amount, lang)}` : '—',
          formatBDT(b.total_payable, lang),
          formatBDT(b.amount_paid, lang),
          formatBDT(b.remaining_amount, lang),
          b.isOverdue ? `${b.status} (OVERDUE)` : b.status,
        ]),
        filename: `nibash_rent_ledger_${ten.unit_number}_${getTodayDhaka()}.pdf`,
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setExportingPdf(null);
    }
  };

  const handleDownloadElecHistoryPdf = async () => {
    if (!selectedLedger?.electricityBills?.length) return;
    setExportingPdf('ELEC');
    try {
      const ten = selectedLedger.tenant;
      const totalElec = selectedLedger.electricityBills.reduce(
        (s, e) => s + Number(e.total_bill || 0),
        0
      );
      await exportStatementPdf({
        title:
          lang === 'bn'
            ? 'বিদ্যুৎ মিটার ও বিল ইতিহাস'
            : 'Electricity Meter & Bill History',
        tenantName: ten.name,
        propertyName: ten.property_name,
        unitNumber: ten.unit_number,
        mobile: ten.mobile,
        generatedDate: formatDateStr(getTodayDhaka(), lang),
        summaryItems: [
          {
            label: lang === 'bn' ? 'মোট রেকর্ড মাস' : 'Total Months',
            value: String(selectedLedger.electricityBills.length),
          },
          {
            label: lang === 'bn' ? 'মোট বিদ্যুৎ বিল' : 'Total Electricity Billed',
            value: formatBDT(totalElec, lang),
          },
        ],
        columns: [
          { label: lang === 'bn' ? 'মাস' : 'Month', align: 'left' },
          { label: lang === 'bn' ? 'ধরন' : 'Mode', align: 'left' },
          { label: t('prevReading'), align: 'right' },
          { label: t('currReading'), align: 'right' },
          { label: t('unitsConsumed'), align: 'right' },
          { label: t('ratePerUnit'), align: 'right' },
          { label: t('totalElectricity'), align: 'right' },
        ],
        rows: selectedLedger.electricityBills.map((eb) => [
          formatMonthLabel(eb.billing_month, lang),
          eb.billing_mode,
          eb.previous_reading !== null ? String(eb.previous_reading) : '—',
          eb.current_reading !== null ? String(eb.current_reading) : '—',
          eb.units_consumed !== null ? String(eb.units_consumed) : '—',
          eb.rate_per_unit !== null ? formatBDT(eb.rate_per_unit, lang) : '—',
          formatBDT(eb.total_bill, lang),
        ]),
        filename: `nibash_electricity_history_${ten.unit_number}_${getTodayDhaka()}.pdf`,
      });
    } catch (err) {
      alert(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setExportingPdf(null);
    }
  };

  const handleCopyElectricityHistory = async () => {
    if (!selectedLedger?.electricityBills?.length) return;
    const ten = selectedLedger.tenant;
    const header =
      lang === 'bn'
        ? `নিবাস (Nibash) — বিদ্যুৎ মিটার ও বিল ইতিহাস\nপ্রপার্টি: ${ten.property_name} | রুম/দোকান: ${ten.unit_number}\nভাড়াটিয়া: ${ten.name}\n`
        : `Nibash — Electricity Meter & Bill History\nProperty: ${ten.property_name} | Unit: ${ten.unit_number}\nTenant: ${ten.name}\n`;
    const lines = selectedLedger.electricityBills.map((eb) => {
      const m = formatMonthLabel(eb.billing_month, lang);
      if (eb.billing_mode === 'METER') {
        const prev = eb.previous_reading ?? '—';
        const curr = eb.current_reading ?? '—';
        const units = eb.units_consumed ?? 0;
        const rate = eb.rate_per_unit ?? 0;
        return `• ${m}: Prev ${prev} → Curr ${curr} (${units} units × ৳${rate}) = ৳${eb.total_bill}`;
      }
      return `• ${m} (${eb.billing_mode}): ৳${eb.total_bill}`;
    });
    const text = `${header}\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedElecHistory(true);
      setTimeout(() => setCopiedElecHistory(false), 2000);
    } catch {
      alert(text);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-slate-900">{t('navTenants')}</h1>
        <button
          onClick={() => setShowAddModal(true)}
          className="h-12 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold flex items-center justify-center gap-2 shadow"
        >
          <UserPlus className="w-5 h-5" />
          <span>{t('addTenant')}</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 flex flex-col sm:flex-row gap-3 justify-between">
        <div className="flex gap-2">
          <button
            onClick={() => setStatusTab('ACTIVE')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm ${
              statusTab === 'ACTIVE'
                ? 'bg-teal-700 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t('activeTenants')}
          </button>
          <button
            onClick={() => setStatusTab('INACTIVE')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm ${
              statusTab === 'INACTIVE'
                ? 'bg-slate-800 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t('formerTenants')}
          </button>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="w-full h-11 pl-10 pr-4 rounded-xl border-2 border-slate-200 text-sm"
          />
        </div>
      </div>

      {/* Mobile Modern-Classic Card View (Zero Horizontal Scroll) */}
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <LoadingIndicator size="sm" />
          </div>
        ) : tenants.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 font-semibold">
            {t('noRecords')}
          </div>
        ) : (
          tenants.map((ten) => (
            <div
              key={ten.id}
              className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-3"
            >
              {/* Top Row: Unit Pill + Move-In Date */}
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 font-extrabold text-sm">
                      {ten.unit_number}
                    </span>
                    <span className="text-xs font-medium text-slate-500 truncate">
                      {ten.property_name}
                    </span>
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-1.5 leading-snug">
                    {ten.name}
                  </div>
                  <a
                    href={`tel:${ten.mobile}`}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 hover:underline mt-0.5"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {ten.mobile}
                  </a>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[10px] font-bold uppercase text-slate-400">
                    {t('moveInDate')}
                  </div>
                  <div className="text-xs font-bold text-slate-700">
                    {formatDateStr(ten.move_in_date, lang)}
                  </div>
                  {ten.move_out_date && (
                    <div className="text-[11px] font-bold text-rose-600 mt-0.5">
                      Out: {formatDateStr(ten.move_out_date, lang)}
                    </div>
                  )}
                </div>
              </div>

              {/* Clean 3-Column Financial Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                  <div className="text-[10px] font-bold text-slate-500 truncate">
                    {lang === 'bn' ? 'মাসিক ভাড়া' : 'Monthly Rent'}
                  </div>
                  <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                    {formatBDT(ten.monthly_rent, lang)}
                  </div>
                </div>
                <div
                  className={`rounded-xl border p-2.5 ${
                    ten.total_due > 0
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50 border-emerald-200'
                  }`}
                >
                  <div
                    className={`text-[10px] font-bold truncate ${
                      ten.total_due > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {t('remaining')}
                  </div>
                  <div
                    className={`text-sm font-extrabold mt-0.5 ${
                      ten.total_due > 0 ? 'text-rose-800' : 'text-emerald-800'
                    }`}
                  >
                    {formatBDT(ten.total_due, lang)}
                  </div>
                </div>
                <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 p-2.5">
                  <div className="text-[10px] font-bold text-indigo-700 truncate">
                    {lang === 'bn' ? 'ডিপোজিট' : 'Deposit'}
                  </div>
                  <div className="text-sm font-extrabold text-indigo-900 mt-0.5">
                    {formatBDT(ten.security_deposit_balance, lang)}
                  </div>
                </div>
              </div>

              {/* Clean Full-Width Details Action */}
              <button
                onClick={() => openLedger(ten.id)}
                className="w-full h-10 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 font-extrabold text-sm transition"
              >
                {t('viewLedger')}
              </button>
            </div>
          ))
        )}
      </div>

      {/* Desktop Table View (Unchanged!) */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-left border-collapse min-w-[820px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3.5">{t('property')} / {t('unitNo')}</th>
              <th className="p-3.5">{t('tenantName')}</th>
              <th className="p-3.5">{t('moveInDate')}</th>
              <th className="p-3.5 text-right">{t('monthlyRent')}</th>
              <th className="p-3.5 text-right">{t('remaining')}</th>
              <th className="p-3.5 text-right">{t('currentBalance')}</th>
              <th className="p-3.5 text-center">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="p-4">
                  <LoadingIndicator size="sm" />
                </td>
              </tr>
            ) : tenants.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">
                  {t('noRecords')}
                </td>
              </tr>
            ) : (
              tenants.map((ten) => (
                <tr key={ten.id} className="hover:bg-slate-50">
                  <td className="p-3.5">
                    <div className="font-extrabold text-slate-900">{ten.unit_number}</div>
                    <div className="text-xs text-slate-500">{ten.property_name}</div>
                  </td>
                  <td className="p-3.5">
                    <div className="font-bold text-slate-900">{ten.name}</div>
                    <div className="text-xs text-slate-600 flex items-center gap-1">
                      <Phone className="w-3 h-3" /> {ten.mobile}
                    </div>
                  </td>
                  <td className="p-3.5 text-slate-700">
                    <div>{formatDateStr(ten.move_in_date, lang)}</div>
                    {ten.move_out_date && (
                      <div className="text-xs text-rose-600">
                        Out: {formatDateStr(ten.move_out_date, lang)}
                      </div>
                    )}
                  </td>
                  <td className="p-3.5 text-right font-bold">{formatBDT(ten.monthly_rent, lang)}</td>
                  <td
                    className={`p-3.5 text-right font-extrabold ${
                      ten.total_due > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatBDT(ten.total_due, lang)}
                  </td>
                  <td className="p-3.5 text-right font-bold text-indigo-700">
                    {formatBDT(ten.security_deposit_balance, lang)}
                  </td>
                  <td className="p-3.5 text-center">
                    <button
                      onClick={() => openLedger(ten.id)}
                      className="px-3.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 font-bold text-xs"
                    >
                      {t('viewLedger')}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add Tenant Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex flex-col shadow-2xl overflow-hidden">
            <div className="bg-teal-800 text-white px-5 py-3.5 flex items-center justify-between shrink-0">
              <h2 className="text-lg sm:text-xl font-bold">{t('addTenant')}</h2>
              <button onClick={() => setShowAddModal(false)} className="p-1.5 rounded-lg bg-teal-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddTenant} className="p-4 sm:p-5 space-y-4 flex-1 min-h-0 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    {t('property')} & {t('unitNo')} ({t('statusVacant')}) *
                  </label>
                  <select
                    required
                    value={formUnitId}
                    onChange={(e) => handleSelectUnit(e.target.value)}
                    className="w-full h-12 px-3 rounded-xl border-2 border-slate-300 text-base font-semibold"
                  >
                    <option value="">
                      {lang === 'bn' ? '-- খালি রুম বা দোকান নির্বাচন করুন --' : '-- Select Vacant Room / Shop --'}
                    </option>
                    {vacantUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.property_name} — {u.unit_number} ({formatBDT(u.monthly_rent, lang)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    {t('tenantName')} *
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    {t('mobileNumber')} *
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    value={formMobile}
                    onChange={(e) => setFormMobile(sanitizeBdPhoneInput(e.target.value))}
                    placeholder="01712345678"
                    className={`w-full h-11 px-3 rounded-xl border ${
                      formMobile && !normalizeBdMobile(formMobile)
                        ? 'border-rose-400 bg-rose-50/40'
                        : 'border-slate-300'
                    }`}
                  />
                  {formMobile && !normalizeBdMobile(formMobile) && (
                    <p className="text-[11px] font-bold text-rose-700 mt-1">
                      {getBdMobileError(lang)}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    {t('moveInDate')} (DD/MM/YYYY) *
                  </label>
                  <DateInput
                    required
                    value={formMoveIn}
                    onChange={setFormMoveIn}
                    className="h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    {t('monthlyRent')} *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={formRent}
                    onChange={(e) => setFormRent(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 font-bold"
                  />
                </div>

                {/* Electricity Billing Arrangement */}
                <div>
                  <label className="block text-sm font-bold text-slate-800 mb-1">
                    {t('electricitySetting')}
                  </label>
                  <select
                    value={formElecMode}
                    onChange={(e) => setFormElecMode(e.target.value as ElectricityMode)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  >
                    <option value="INCLUDED">{t('elecIncluded')}</option>
                    <option value="FIXED">{t('elecFixed')}</option>
                    <option value="METER">{t('elecMeter')}</option>
                    <option value="NONE">{t('elecNone')}</option>
                  </select>
                </div>

                {formElecMode === 'FIXED' && (
                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      {t('elecFixed')} (BDT)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={formFixedElec}
                      onChange={(e) => setFormFixedElec(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300"
                    />
                  </div>
                )}

                {formElecMode === 'METER' && (
                  <div>
                    <label className="block text-sm font-bold text-slate-800 mb-1">
                      {t('ratePerUnit')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={formMeterRate}
                      onChange={(e) => setFormMeterRate(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-300"
                    />
                  </div>
                )}

                {/* Optional Fields */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    {t('openingDeposit')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formDeposit}
                    onChange={(e) => setFormDeposit(e.target.value)}
                    placeholder="0"
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    {t('fatherHusbandName')}
                  </label>
                  <input
                    type="text"
                    value={formFather}
                    onChange={(e) => setFormFather(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    {t('nidNumber')}
                  </label>
                  <input
                    type="text"
                    value={formNid}
                    onChange={(e) => setFormNid(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    {t('permanentAddress')}
                  </label>
                  <input
                    type="text"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              {formError && (
                <div className="p-3 rounded-xl bg-rose-100 text-rose-900 text-sm font-bold">
                  {formError}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="h-12 px-5 rounded-xl bg-slate-100 text-slate-800 font-bold"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 h-12 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold"
                >
                  {saving ? t('loading') : t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tenant Full Profile & Due Ledger Modal */}
      {selectedLedger && (
        <div className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[calc(100dvh-1.5rem)] flex flex-col shadow-2xl overflow-hidden">
            <div className="bg-slate-900 text-white px-4 sm:px-5 py-3.5 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-2">
                <h2 className="text-lg sm:text-xl font-bold flex items-center gap-2 flex-wrap">
                  <span className="truncate">{selectedLedger.tenant.name}</span>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full ${
                      selectedLedger.tenant.status === 'ACTIVE'
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-500 text-white'
                    }`}
                  >
                    {selectedLedger.tenant.status}
                  </span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 truncate">
                  {selectedLedger.tenant.property_name} • {selectedLedger.tenant.unit_number} •{' '}
                  {selectedLedger.tenant.mobile}
                </p>
              </div>
              <button
                onClick={() => setSelectedLedger(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-5 flex-1 min-h-0 overflow-y-auto">
              {/* Complete Tenant Profile Details Card */}
              <div className="rounded-2xl border-2 border-slate-200 bg-slate-50/80 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <h3 className="font-extrabold text-slate-900 flex items-center gap-2 text-base">
                    <User className="w-5 h-5 text-teal-700" />
                    {lang === 'bn' ? 'ভাড়াটিয়ার সম্পূর্ণ তথ্য' : 'Tenant Profile Information'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => openEditInfoModal(selectedLedger.tenant)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-teal-50 border border-teal-300 text-teal-900 font-bold text-xs flex items-center gap-1.5 shadow-2xs"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'তথ্য এডিট করুন' : 'Edit Profile Info'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
                  <div className="bg-white rounded-xl p-3 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500 uppercase">{t('tenantName')}</div>
                    <div className="font-extrabold text-slate-900 mt-0.5">{selectedLedger.tenant.name}</div>
                  </div>

                  <div className="bg-white rounded-xl p-3 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <Phone className="w-3 h-3 text-teal-600" />
                      {t('mobileNumber')}
                    </div>
                    <a
                      href={`tel:${selectedLedger.tenant.mobile}`}
                      className="font-extrabold text-teal-800 hover:underline mt-0.5 block"
                    >
                      {selectedLedger.tenant.mobile}
                    </a>
                  </div>

                  <div className="bg-white rounded-xl p-3 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <IdCard className="w-3.5 h-3.5 text-indigo-600" />
                      {lang === 'bn' ? 'জাতীয় পরিচয়পত্র (NID)' : 'NID Number'}
                    </div>
                    <div className="font-mono font-extrabold text-slate-900 mt-0.5">
                      {selectedLedger.tenant.nid_number || (lang === 'bn' ? 'দেওয়া হয়নি' : 'Not provided')}
                    </div>
                  </div>

                  <div className="bg-white rounded-xl p-3 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500 uppercase">
                      {lang === 'bn' ? 'পিতা / স্বামীর নাম' : 'Father / Husband Name'}
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {selectedLedger.tenant.father_or_husband_name || (lang === 'bn' ? 'দেওয়া হয়নি' : 'Not provided')}
                    </div>
                  </div>

                  <div className="bg-white rounded-xl p-3 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-500" />
                      {t('moveInDate')} {selectedLedger.tenant.move_out_date ? ` / ${t('moveOutDate')}` : ''}
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {formatDateStr(selectedLedger.tenant.move_in_date, lang)}
                      {selectedLedger.tenant.move_out_date && (
                        <span className="text-rose-700">
                          {' '}→ {formatDateStr(selectedLedger.tenant.move_out_date, lang)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-white rounded-xl p-3 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <Zap className="w-3 h-3 text-amber-500" />
                      {t('electricitySetting')}
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {selectedLedger.tenant.electricity_mode === 'INCLUDED'
                        ? t('elecIncluded')
                        : selectedLedger.tenant.electricity_mode === 'FIXED'
                          ? `${t('elecFixed')} (${formatBDT(selectedLedger.tenant.fixed_electricity_amount, lang)})`
                          : selectedLedger.tenant.electricity_mode === 'METER'
                            ? `${t('elecMeter')} (${formatBDT(selectedLedger.tenant.meter_rate_per_unit, lang)}/unit)`
                            : t('elecNone')}
                    </div>
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3 bg-white rounded-xl p-3 border border-slate-200">
                    <div className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-rose-500" />
                      {lang === 'bn' ? 'স্থায়ী ঠিকানা' : 'Permanent Address'}
                    </div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {selectedLedger.tenant.permanent_address || (lang === 'bn' ? 'দেওয়া হয়নি' : 'Not provided')}
                    </div>
                  </div>

                  {selectedLedger.tenant.notes && (
                    <div className="sm:col-span-2 lg:col-span-3 bg-amber-50/70 rounded-xl p-3 border border-amber-200">
                      <div className="text-[11px] font-bold text-amber-900 uppercase">{t('remarks')}</div>
                      <div className="text-sm text-amber-950 whitespace-pre-line mt-0.5">
                        {selectedLedger.tenant.notes}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Separate Outstanding Due vs Security Deposit Strip (SRS Rule 10 & 11) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">{t('monthlyRent')}</div>
                  <div className="text-lg font-extrabold">
                    {formatBDT(selectedLedger.tenant.monthly_rent, lang)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="text-xs text-rose-700 font-bold">{t('totalOutstanding')}</div>
                  <div className="text-lg font-extrabold text-rose-800">
                    {formatBDT(selectedLedger.summary.totalOutstanding, lang)}
                  </div>
                  <div className="text-[11px] text-rose-600">
                    {t('prevMonthDue')}: {formatBDT(selectedLedger.summary.previousMonthsDue, lang)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200">
                  <div className="text-xs text-indigo-700 font-bold">
                    {t('currentBalance')} ({lang === 'bn' ? 'আলাদা' : 'Separate'})
                  </div>
                  <div className="text-lg font-extrabold text-indigo-900">
                    {formatBDT(selectedLedger.summary.securityDepositBalance, lang)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">
                    {lang === 'bn' ? 'সর্বশেষ পরিশোধ' : 'Last Payment'}
                  </div>
                  <div className="text-base font-bold">
                    {formatDateStr(selectedLedger.summary.lastPaymentDate, lang)}
                  </div>
                </div>
              </div>

              {/* Action Buttons (Full-width stack on mobile, row on desktop) */}
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-2.5">
                <button
                  onClick={() => setShowCollectModal(true)}
                  className="h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm flex items-center justify-center gap-2"
                >
                  <Wallet className="w-4 h-4" />
                  {t('collectRentBtn')}
                </button>
                {selectedLedger.tenant.status === 'ACTIVE' && (
                  <>
                    <button
                      onClick={() => {
                        setNewRentVal(String(selectedLedger.tenant.monthly_rent));
                        setShowRentChangeModal(true);
                      }}
                      className="h-11 px-4 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-bold text-sm flex items-center justify-center gap-2"
                    >
                      <Edit3 className="w-4 h-4" />
                      {t('changeRent')}
                    </button>
                    <button
                      onClick={() => {
                        setMoveOutDepositAction('NONE');
                        setMoveOutDepositAmount('');
                        setMoveOutDepositMethod('CASH');
                        setMoveOutBkashNum('');
                        setMoveOutBkashTrx('');
                        setShowMoveOutModal(true);
                      }}
                      className="h-11 px-4 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-900 font-bold text-sm flex items-center justify-center gap-2"
                    >
                      <UserMinus className="w-4 h-4" />
                      {t('moveOut')}
                    </button>
                  </>
                )}
              </div>

              {/* Month-wise Due Ledger: Mobile Cards + Desktop Table */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h3 className="font-extrabold text-slate-800">
                    {lang === 'bn' ? 'মাস অনুযায়ী ভাড়া ও বকেয়া হিসাব' : 'Month-wise Rent & Due Ledger'}
                  </h3>
                  {selectedLedger.bills.length > 0 && (
                    <button
                      type="button"
                      disabled={exportingPdf === 'RENT'}
                      onClick={handleDownloadRentLedgerPdf}
                      className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 font-bold text-xs inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {exportingPdf === 'RENT'
                        ? t('loading')
                        : lang === 'bn'
                          ? 'পিডিএফ / প্রিন্ট (PDF)'
                          : 'PDF Print'}
                    </button>
                  )}
                </div>

                {/* Mobile Cards (Zero Horizontal Scroll) */}
                <div className="md:hidden space-y-2.5">
                  {selectedLedger.bills.length === 0 ? (
                    <div className="p-4 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
                      {t('noRecords')}
                    </div>
                  ) : (
                    selectedLedger.bills.map((b) => (
                      <div
                        key={b.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                          <span className="font-extrabold text-slate-900 text-sm">
                            {formatMonthLabel(b.billing_month, lang)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${
                                b.status === 'PAID'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : b.status === 'PARTIAL'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {b.status}
                            </span>
                            {b.isOverdue && (
                              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-rose-600 text-white">
                                OVERDUE
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div className="bg-slate-50 rounded-lg p-2">
                            <div className="text-[10px] text-slate-500 font-bold">{t('originalRent')}</div>
                            <div className="font-extrabold text-slate-900 mt-0.5">
                              {formatBDT(b.base_rent, lang)}
                            </div>
                          </div>
                          <div className="bg-slate-50 rounded-lg p-2">
                            <div className="text-[10px] text-slate-500 font-bold">
                              {lang === 'bn' ? 'বিদ্যুৎ' : 'Electricity'}
                            </div>
                            <div className="font-extrabold text-slate-900 mt-0.5">
                              {formatBDT(b.electricity_amount, lang)}
                            </div>
                          </div>
                          <div
                            className={`rounded-lg p-2 ${
                              b.discount_amount > 0
                                ? 'bg-yellow-100 border border-yellow-300'
                                : 'bg-slate-50'
                            }`}
                          >
                            <div className="text-[10px] text-slate-600 font-bold">{t('discount')}</div>
                            <div className="font-extrabold text-yellow-950 mt-0.5">
                              {b.discount_amount > 0 ? `-${formatBDT(b.discount_amount, lang)}` : '—'}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div className="bg-slate-100 rounded-lg p-2">
                            <div className="text-[10px] text-slate-600 font-bold">{t('netPayable')}</div>
                            <div className="font-extrabold text-slate-900 mt-0.5">
                              {formatBDT(b.total_payable, lang)}
                            </div>
                          </div>
                          <div className="bg-emerald-50 rounded-lg p-2">
                            <div className="text-[10px] text-emerald-700 font-bold">{t('paid')}</div>
                            <div className="font-extrabold text-emerald-800 mt-0.5">
                              {formatBDT(b.amount_paid, lang)}
                            </div>
                          </div>
                          <div className="bg-rose-50 rounded-lg p-2">
                            <div className="text-[10px] text-rose-700 font-bold">{t('remaining')}</div>
                            <div className="font-extrabold text-rose-800 mt-0.5">
                              {formatBDT(b.remaining_amount, lang)}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop Table (Unchanged!) */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                      <tr>
                        <th className="p-2.5">{lang === 'bn' ? 'মাস' : 'Month'}</th>
                        <th className="p-2.5 text-right">{t('originalRent')}</th>
                        <th className="p-2.5 text-right">{t('totalElectricity')}</th>
                        <th className="p-2.5 text-right">{t('discount')}</th>
                        <th className="p-2.5 text-right">{t('netPayable')}</th>
                        <th className="p-2.5 text-right">{t('paid')}</th>
                        <th className="p-2.5 text-right">{t('remaining')}</th>
                        <th className="p-2.5 text-center">{t('status')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedLedger.bills.map((b) => (
                        <tr key={b.id}>
                          <td className="p-2.5 font-bold">
                            {formatMonthLabel(b.billing_month, lang)}
                          </td>
                          <td className="p-2.5 text-right">{formatBDT(b.base_rent, lang)}</td>
                          <td className="p-2.5 text-right">{formatBDT(b.electricity_amount, lang)}</td>
                          <td className="p-2.5 text-right">
                            {b.discount_amount > 0 ? (
                              <span className="bg-yellow-200 text-yellow-950 font-extrabold px-2 py-0.5 rounded">
                                -{formatBDT(b.discount_amount, lang)}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="p-2.5 text-right font-bold">
                            {formatBDT(b.total_payable, lang)}
                          </td>
                          <td className="p-2.5 text-right text-emerald-700 font-bold">
                            {formatBDT(b.amount_paid, lang)}
                          </td>
                          <td className="p-2.5 text-right text-rose-700 font-extrabold">
                            {formatBDT(b.remaining_amount, lang)}
                          </td>
                          <td className="p-2.5 text-center">
                            <span
                              className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${
                                b.status === 'PAID'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : b.status === 'PARTIAL'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {b.status}
                            </span>
                            {b.isOverdue && (
                              <div className="text-[10px] font-bold text-rose-700 mt-0.5">
                                OVERDUE
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Electricity Meter & Bill History (Mobile Cards + Desktop Table + Copy for WhatsApp) */}
              {selectedLedger.electricityBills && selectedLedger.electricityBills.length > 0 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h3 className="font-extrabold text-slate-800 flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-amber-500" />
                      {lang === 'bn'
                        ? 'বিদ্যুৎ মিটার ও বিল ইতিহাস'
                        : 'Electricity Meter & Bill History'}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={exportingPdf === 'ELEC'}
                        onClick={handleDownloadElecHistoryPdf}
                        className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 font-bold text-xs inline-flex items-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {exportingPdf === 'ELEC'
                          ? t('loading')
                          : lang === 'bn'
                            ? 'পিডিএফ / প্রিন্ট (PDF)'
                            : 'PDF Print'}
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyElectricityHistory}
                        className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-900 font-bold text-xs inline-flex items-center gap-1.5"
                      >
                        {copiedElecHistory ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedElecHistory
                          ? lang === 'bn'
                            ? 'কপি হয়েছে!'
                            : 'Copied!'
                          : lang === 'bn'
                            ? 'হিসাব কপি করুন (WhatsApp)'
                            : 'Copy History (Share)'}
                      </button>
                    </div>
                  </div>

                  {/* Mobile Cards */}
                  <div className="md:hidden space-y-2">
                    {selectedLedger.electricityBills.map((eb) => (
                      <div
                        key={eb.id}
                        className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-slate-900 text-sm">
                            {formatMonthLabel(eb.billing_month, lang)}
                          </span>
                          <span className="font-extrabold text-sky-900 text-sm">
                            {formatBDT(eb.total_bill, lang)}
                          </span>
                        </div>
                        {eb.billing_mode === 'METER' ? (
                          <div className="grid grid-cols-3 gap-1.5 text-xs">
                            <div className="bg-white rounded-lg p-1.5 border border-sky-100">
                              <div className="text-[10px] text-slate-500 font-bold">
                                {lang === 'bn' ? 'আগের → বর্তমান' : 'Prev → Curr'}
                              </div>
                              <div className="font-mono font-bold text-slate-900">
                                {eb.previous_reading ?? '—'} → {eb.current_reading ?? '—'}
                              </div>
                            </div>
                            <div className="bg-white rounded-lg p-1.5 border border-sky-100">
                              <div className="text-[10px] text-slate-500 font-bold">
                                {t('unitsConsumed')}
                              </div>
                              <div className="font-extrabold text-slate-900">
                                {eb.units_consumed ?? 0}
                              </div>
                            </div>
                            <div className="bg-white rounded-lg p-1.5 border border-sky-100">
                              <div className="text-[10px] text-slate-500 font-bold">
                                {lang === 'bn' ? 'দর/ইউনিট' : 'Rate/Unit'}
                              </div>
                              <div className="font-bold text-slate-900">
                                {eb.rate_per_unit !== null ? formatBDT(eb.rate_per_unit, lang) : '—'}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs text-slate-600 font-semibold">
                            {lang === 'bn' ? 'ধরন:' : 'Mode:'} {eb.billing_mode}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto border border-sky-200 rounded-xl">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-sky-50 text-xs uppercase text-sky-900">
                        <tr>
                          <th className="p-2.5">{lang === 'bn' ? 'মাস' : 'Month'}</th>
                          <th className="p-2.5">{lang === 'bn' ? 'ধরন' : 'Mode'}</th>
                          <th className="p-2.5 text-right">{t('prevReading')}</th>
                          <th className="p-2.5 text-right">{t('currReading')}</th>
                          <th className="p-2.5 text-right">{t('unitsConsumed')}</th>
                          <th className="p-2.5 text-right">{t('ratePerUnit')}</th>
                          <th className="p-2.5 text-right">{t('totalElectricity')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedLedger.electricityBills.map((eb) => (
                          <tr key={eb.id}>
                            <td className="p-2.5 font-bold">
                              {formatMonthLabel(eb.billing_month, lang)}
                            </td>
                            <td className="p-2.5 text-xs font-bold text-slate-600">
                              {eb.billing_mode}
                            </td>
                            <td className="p-2.5 text-right font-mono">
                              {eb.previous_reading !== null ? eb.previous_reading : '—'}
                            </td>
                            <td className="p-2.5 text-right font-mono font-bold">
                              {eb.current_reading !== null ? eb.current_reading : '—'}
                            </td>
                            <td className="p-2.5 text-right font-bold">
                              {eb.units_consumed !== null ? eb.units_consumed : '—'}
                            </td>
                            <td className="p-2.5 text-right">
                              {eb.rate_per_unit !== null ? formatBDT(eb.rate_per_unit, lang) : '—'}
                            </td>
                            <td className="p-2.5 text-right font-extrabold text-sky-900">
                              {formatBDT(eb.total_bill, lang)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Payment History: Mobile Cards + Desktop Table */}
              <div>
                <h3 className="font-extrabold text-slate-800 mb-2">
                  {lang === 'bn' ? 'পেমেন্ট ও রসিদ ইতিহাস' : 'Payment & Receipt History'}
                </h3>

                {/* Mobile Cards (Zero Horizontal Scroll) */}
                <div className="md:hidden space-y-2.5">
                  {selectedLedger.payments.length === 0 ? (
                    <div className="p-4 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
                      {t('noRecords')}
                    </div>
                  ) : (
                    selectedLedger.payments.map((p) => {
                      const isInactive = p.status !== 'ACTIVE';
                      const shortNo = p.receipt_number.match(/(\d+)$/)
                        ? `#${p.receipt_number.match(/(\d+)$/)![1].slice(-4)}`
                        : p.receipt_number;
                      return (
                        <div
                          key={p.id}
                          className={`rounded-xl border p-3.5 space-y-2.5 ${
                            isInactive
                              ? 'bg-slate-50 border-slate-200 opacity-70'
                              : 'bg-white border-slate-200 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-extrabold text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-900">
                                  {shortNo}
                                </span>
                                {isInactive && (
                                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800">
                                    {p.status}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 mt-1">
                                {formatDateStr(p.payment_date, lang)} • {p.payment_time.slice(0, 5)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div
                                className={`font-extrabold text-base ${
                                  isInactive ? 'line-through text-slate-400' : 'text-slate-900'
                                }`}
                              >
                                {formatBDT(p.amount_received, lang)}
                              </div>
                              <span
                                className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                  p.payment_method === 'BKASH'
                                    ? 'bg-pink-100 text-pink-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {p.payment_method}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                            <span className="text-[11px] text-slate-500 truncate">
                              {p.entered_by_name} ({p.entered_by_role === 'ADMIN' ? 'Admin' : 'Cashier'})
                            </span>
                            <button
                              onClick={() => openReceipt(p.id)}
                              className="px-3 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-300 text-teal-900 font-bold text-xs inline-flex items-center gap-1 shrink-0"
                            >
                              <Printer className="w-3.5 h-3.5" /> POS
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Table (Unchanged!) */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                      <tr>
                        <th className="p-2.5">{t('receiptNo')}</th>
                        <th className="p-2.5">{t('date')} / {t('time')}</th>
                        <th className="p-2.5">{t('paymentMethod')}</th>
                        <th className="p-2.5 text-right">{t('amount')}</th>
                        <th className="p-2.5">{lang === 'bn' ? 'এন্ট্রি' : 'Entered By'}</th>
                        <th className="p-2.5 text-center">{t('reprintReceipt')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedLedger.payments.map((p) => (
                        <tr key={p.id} className={p.status !== 'ACTIVE' ? 'opacity-60 line-through' : ''}>
                          <td className="p-2.5 font-mono font-bold">{p.receipt_number}</td>
                          <td className="p-2.5">
                            {formatDateStr(p.payment_date, lang)} {p.payment_time}
                          </td>
                          <td className="p-2.5 font-bold">{p.payment_method}</td>
                          <td className="p-2.5 text-right font-extrabold">
                            {formatBDT(p.amount_received, lang)}
                          </td>
                          <td className="p-2.5 text-xs">
                            {p.entered_by_name} ({p.entered_by_role})
                          </td>
                          <td className="p-2.5 text-center">
                            <button
                              onClick={() => openReceipt(p.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs"
                            >
                              <Printer className="w-3.5 h-3.5" /> POS
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Rent Change History */}
              {selectedLedger.rentChanges.length > 0 && (
                <div>
                  <h3 className="font-extrabold text-slate-800 mb-2">
                    {lang === 'bn' ? 'ভাড়া পরিবর্তনের ইতিহাস' : 'Rent Change History'}
                  </h3>
                  <div className="space-y-1.5">
                    {selectedLedger.rentChanges.map((rc) => (
                      <div
                        key={rc.id}
                        className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs flex justify-between"
                      >
                        <span>
                          <strong>{formatMonthLabel(rc.effective_month, lang)}</strong>:{' '}
                          {formatBDT(rc.old_rent, lang)} → <strong>{formatBDT(rc.new_rent, lang)}</strong>{' '}
                          ({rc.reason || 'Updated'})
                        </span>
                        <span className="text-slate-600">{rc.changed_by_name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Tenant Profile Info Modal */}
      {showEditInfoModal && selectedLedger && (
        <div className="fixed inset-0 z-[60] h-[100dvh] bg-black/65 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
          <form
            onSubmit={handleSaveTenantInfo}
            className="bg-white rounded-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {lang === 'bn' ? 'ভাড়াটিয়ার তথ্য এডিট করুন' : 'Edit Tenant Profile Information'}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditInfoModal(false)}
                className="p-1.5 rounded-lg bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{t('tenantName')} *</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t('mobileNumber')} *</label>
                <input
                  type="tel"
                  inputMode="tel"
                  required
                  value={editMobile}
                  onChange={(e) => setEditMobile(sanitizeBdPhoneInput(e.target.value))}
                  placeholder="01712345678"
                  className={`w-full h-11 px-3 rounded-xl border ${
                    editMobile && !normalizeBdMobile(editMobile)
                      ? 'border-rose-400 bg-rose-50/40'
                      : 'border-slate-300'
                  }`}
                />
                {editMobile && !normalizeBdMobile(editMobile) && (
                  <p className="text-[11px] font-bold text-rose-700 mt-1">
                    {getBdMobileError(lang)}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t('fatherHusbandName')}</label>
                <input
                  type="text"
                  value={editFather}
                  onChange={(e) => setEditFather(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t('nidNumber')}</label>
                <input
                  type="text"
                  value={editNid}
                  onChange={(e) => setEditNid(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">{t('permanentAddress')}</label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t('electricitySetting')}</label>
                <select
                  value={editElecMode}
                  onChange={(e) => setEditElecMode(e.target.value as ElectricityMode)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300"
                >
                  <option value="INCLUDED">{t('elecIncluded')}</option>
                  <option value="FIXED">{t('elecFixed')}</option>
                  <option value="METER">{t('elecMeter')}</option>
                  <option value="NONE">{t('elecNone')}</option>
                </select>
              </div>
              {editElecMode === 'FIXED' && (
                <div>
                  <label className="block text-xs font-bold mb-1">Fixed Electricity (BDT)</label>
                  <input
                    type="number"
                    min="0"
                    value={editFixedElec}
                    onChange={(e) => setEditFixedElec(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
              )}
              {editElecMode === 'METER' && (
                <div>
                  <label className="block text-xs font-bold mb-1">{t('ratePerUnit')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editMeterRate}
                    onChange={(e) => setEditMeterRate(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">{t('remarksOptional')}</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowEditInfoModal(false)}
                className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold"
              >
                {t('save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rent Change Modal */}
      {showRentChangeModal && selectedLedger && (
        <div className="fixed inset-0 z-[60] bg-black/65 flex items-center justify-center p-4">
          <form
            onSubmit={handleRentChange}
            className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-extrabold">{t('changeRent')}</h3>
            <p className="text-xs text-slate-600">
              {lang === 'bn'
                ? 'আগের মাসের ভাড়ার হিসাব কখনো পরিবর্তন হবে না। শুধুমাত্র কার্যকর মাস থেকে নতুন ভাড়া প্রযোজ্য হবে।'
                : 'Previous months rent records will NEVER change. New rent applies from the effective month onward.'}
            </p>
            <div>
              <label className="block text-sm font-bold mb-1">{t('newRent')} *</label>
              <input
                type="number"
                required
                min="0"
                value={newRentVal}
                onChange={(e) => setNewRentVal(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
              />
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">{t('effectiveMonth')} *</label>
              <input
                type="month"
                required
                value={effectiveMonth}
                onChange={(e) => setEffectiveMonth(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300"
              />
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">{t('reason')}</label>
              <input
                type="text"
                value={rentReason}
                onChange={(e) => setRentReason(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRentChangeModal(false)}
                className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-xl bg-teal-700 text-white font-bold"
              >
                {t('save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Out Modal (with Optional Deposit Clear / Partial Refund / Partial Add) */}
      {showMoveOutModal && selectedLedger && (
        <div className="fixed inset-0 z-[60] h-[100dvh] bg-black/65 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
          <form
            onSubmit={handleMoveOut}
            className="bg-white rounded-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-rose-800">{t('moveOut')}</h3>
              <button
                type="button"
                onClick={() => setShowMoveOutModal(false)}
                className="p-1.5 rounded-lg bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Separate Outstanding Due & Security Deposit Strip (SRS Rule 11) */}
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-amber-950">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{t('depositNoAutoDeduct')}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="bg-white rounded-lg p-2.5 border border-rose-200">
                  <div className="text-[11px] text-rose-700 font-bold">{t('totalOutstanding')}</div>
                  <div className="text-base font-extrabold text-rose-800">
                    {formatBDT(selectedLedger.summary.totalOutstanding, lang)}
                  </div>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-indigo-200">
                  <div className="text-[11px] text-indigo-700 font-bold">{t('currentBalance')}</div>
                  <div className="text-base font-extrabold text-indigo-900">
                    {formatBDT(selectedLedger.summary.securityDepositBalance, lang)}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-bold mb-1">
                {t('moveOutDate')} (DD/MM/YYYY) *
              </label>
              <DateInput
                required
                value={moveOutDate}
                onChange={setMoveOutDate}
                className="h-11 px-3 rounded-xl border-2 border-slate-300"
              />
            </div>

            {/* Security Deposit Action right inside Move-Out */}
            <div className="rounded-xl border-2 border-indigo-200 bg-indigo-50/50 p-3.5 space-y-3">
              <div className="text-sm font-extrabold text-indigo-950">
                {lang === 'bn'
                  ? 'সিকিউরিটি ডিপোজিট সমন্বয় (ঐচ্ছিক)'
                  : 'Security Deposit Settlement (Optional)'}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMoveOutDepositAction('NONE');
                    setMoveOutDepositAmount('');
                  }}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold border-2 transition ${
                    moveOutDepositAction === 'NONE'
                      ? 'bg-slate-800 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {lang === 'bn' ? 'কোনো পরিবর্তন নয়' : 'Keep As-Is'}
                </button>

                {/* Rule 12: Only Admin can refund Security Deposit */}
                {user?.role === 'ADMIN' && selectedLedger.summary.securityDepositBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoveOutDepositAction('REFUND');
                      setMoveOutDepositAmount(
                        String(selectedLedger.summary.securityDepositBalance)
                      );
                    }}
                    className={`py-2 px-2.5 rounded-xl text-xs font-bold border-2 transition ${
                      moveOutDepositAction === 'REFUND'
                        ? 'bg-rose-700 text-white border-rose-800'
                        : 'bg-white text-rose-800 border-rose-200 hover:bg-rose-50'
                    }`}
                  >
                    {lang === 'bn' ? 'ডিপোজিট ফেরত (সম্পূর্ণ/আংশিক)' : 'Return / Clear Deposit'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMoveOutDepositAction('ADD');
                    setMoveOutDepositAmount('');
                  }}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold border-2 transition ${
                    moveOutDepositAction === 'ADD'
                      ? 'bg-indigo-700 text-white border-indigo-800'
                      : 'bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-50'
                  }`}
                >
                  {lang === 'bn' ? 'আংশিক ডিপোজিট যোগ' : 'Add Partial Deposit'}
                </button>
              </div>

              {user?.role === 'CASHIER' && selectedLedger.summary.securityDepositBalance > 0 && (
                <div className="text-[11px] font-semibold text-indigo-800">
                  {lang === 'bn'
                    ? 'নোট: সিকিউরিটি ডিপোজিট ফেরত (Refund) শুধুমাত্র অ্যাডমিন দিতে পারবেন।'
                    : 'Note: Security deposit refunds can only be issued by Admin.'}
                </div>
              )}

              {moveOutDepositAction !== 'NONE' && (
                <div className="space-y-2.5 pt-1">
                  {moveOutDepositAction === 'REFUND' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setMoveOutDepositAmount(
                            String(selectedLedger.summary.securityDepositBalance)
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-900 text-xs font-bold"
                      >
                        {lang === 'bn' ? 'সম্পূর্ণ ফেরত (Clear):' : 'Clear Full:'}{' '}
                        {formatBDT(selectedLedger.summary.securityDepositBalance, lang)}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-bold mb-1">
                        {moveOutDepositAction === 'REFUND'
                          ? lang === 'bn'
                            ? 'ফেরতের পরিমাণ (BDT) *'
                            : 'Refund Amount (BDT) *'
                          : lang === 'bn'
                            ? 'জমার পরিমাণ (BDT) *'
                            : 'Deposit Amount (BDT) *'}
                      </label>
                      <input
                        type="number"
                        required
                        min="1"
                        max={
                          moveOutDepositAction === 'REFUND'
                            ? selectedLedger.summary.securityDepositBalance
                            : undefined
                        }
                        value={moveOutDepositAmount}
                        onChange={(e) => setMoveOutDepositAmount(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border-2 border-indigo-300 bg-white font-extrabold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">{t('paymentMethod')}</label>
                      <select
                        value={moveOutDepositMethod}
                        onChange={(e) =>
                          setMoveOutDepositMethod(e.target.value as 'CASH' | 'BKASH')
                        }
                        className="w-full h-11 px-3 rounded-xl border border-indigo-300 bg-white font-bold"
                      >
                        <option value="CASH">{t('cash')}</option>
                        <option value="BKASH">{t('bkash')}</option>
                      </select>
                    </div>
                  </div>

                  {moveOutDepositMethod === 'BKASH' && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="tel"
                        inputMode="tel"
                        required
                        placeholder="01712345678"
                        value={moveOutBkashNum}
                        onChange={(e) => setMoveOutBkashNum(sanitizeBdPhoneInput(e.target.value))}
                        className="h-10 px-3 rounded-lg border border-pink-300 bg-white text-xs"
                      />
                      <input
                        type="text"
                        required
                        placeholder={t('bkashTrxId')}
                        value={moveOutBkashTrx}
                        onChange={(e) => setMoveOutBkashTrx(e.target.value)}
                        className="h-10 px-3 rounded-lg border border-pink-300 bg-white text-xs"
                      />
                    </div>
                  )}

                  {moveOutDepositAction === 'REFUND' && moveOutDepositAmount && (
                    <div className="text-xs font-bold text-indigo-900">
                      {lang === 'bn' ? 'ফেরতের পর বাকি ডিপোজিট:' : 'Remaining Deposit After Refund:'}{' '}
                      {formatBDT(
                        Math.max(
                          0,
                          selectedLedger.summary.securityDepositBalance -
                            Number(moveOutDepositAmount || 0)
                        ),
                        lang
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-bold mb-1">{t('remarksOptional')}</label>
              <input
                type="text"
                value={moveOutNotes}
                onChange={(e) => setMoveOutNotes(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowMoveOutModal(false)}
                className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold"
              >
                {t('confirm')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Collect Payment from Tenant Ledger */}
      {showCollectModal && selectedLedger && (
        <CollectPaymentModal
          tenantId={selectedLedger.tenant.id}
          tenantName={selectedLedger.tenant.name}
          unitNumber={selectedLedger.tenant.unit_number}
          propertyName={selectedLedger.tenant.property_name}
          currentMonthDue={selectedLedger.summary.currentMonthDue}
          previousMonthsDue={selectedLedger.summary.previousMonthsDue}
          totalOutstanding={selectedLedger.summary.totalOutstanding}
          securityDepositBalance={selectedLedger.summary.securityDepositBalance}
          onClose={() => setShowCollectModal(false)}
          onSuccess={async (receipt) => {
            setShowCollectModal(false);
            setActiveReceipt(receipt);
            await openLedger(selectedLedger.tenant.id);
            await loadTenants();
          }}
        />
      )}

      {activeReceipt && (
        <PosReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
      )}
    </div>
  );
}
