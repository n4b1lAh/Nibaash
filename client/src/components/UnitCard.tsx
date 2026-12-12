import { AlertTriangle, CheckCircle2, Clock, DoorOpen, Phone, Store, Home, Wallet } from 'lucide-react';
import { UnitItem } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { formatBDT } from '../utils/format';

interface UnitCardProps {
  unit: UnitItem;
  onCollectRent: (unit: UnitItem) => void;
  onViewTenant: (unit: UnitItem) => void;
  onAssignTenant: (unit: UnitItem) => void;
}

export function UnitCard({
  unit,
  onCollectRent,
  onViewTenant,
  onAssignTenant,
}: UnitCardProps) {
  const { lang, t } = useLanguage();

  // Strict SRS Visual Color Mapping:
  // GREEN: Occupied and fully paid
  // BLUE: Partially paid (remains Blue even after 10th, WITH Overdue Warning!)
  // RED: Unpaid & overdue (or unpaid)
  // GREY: Vacant
  const theme = {
    GREEN: {
      card: 'bg-emerald-50 border-emerald-500',
      badge: 'bg-emerald-600 text-white',
      label: t('statusPaid'),
      icon: CheckCircle2,
    },
    BLUE: {
      card: 'bg-blue-50 border-blue-500',
      badge: 'bg-blue-600 text-white',
      label: t('statusPartial'),
      icon: Clock,
    },
    RED: {
      card: 'bg-rose-50 border-rose-500',
      badge: 'bg-rose-600 text-white',
      label: unit.isWithinGracePeriod ? t('statusDueSoon') : t('statusOverdue'),
      icon: AlertTriangle,
    },
    GREY: {
      card: 'bg-slate-100 border-slate-300',
      badge: 'bg-slate-500 text-white',
      label: t('statusVacant'),
      icon: DoorOpen,
    },
  }[unit.visualStatus];

  const StatusIcon = theme.icon;

  return (
    <div
      className={`rounded-2xl border-2 p-4 shadow-xs transition hover:shadow-md flex flex-col justify-between overflow-hidden min-w-0 ${theme.card}`}
    >
      <div className="min-w-0">
        {/* Header Row: Unit Number + Status Pill (wraps cleanly, never overflows!) */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {unit.unit_type === 'COMMERCIAL' ? (
              <Store className="w-5 h-5 text-slate-700 shrink-0" />
            ) : (
              <Home className="w-5 h-5 text-slate-700 shrink-0" />
            )}
            <span className="text-lg font-extrabold text-slate-900 truncate">
              {unit.unit_number}
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold leading-snug max-w-full ${theme.badge}`}
          >
            <StatusIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{theme.label}</span>
          </span>
        </div>

        {/* Property Name + Floor on its own full-width line */}
        <div className="text-xs font-medium text-slate-600 truncate mb-2">
          {unit.property_name}
          {unit.floor ? ` • ${unit.floor}` : ''}
        </div>

        {/* SRS Rule: Partially paid unit after due date stays BLUE AND shows explicit Overdue Warning */}
        {unit.visualStatus === 'BLUE' && unit.isOverdue && (
          <div className="mb-2.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-200 border border-amber-500 text-amber-950 text-xs font-extrabold">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            <span>{t('overdueWarning')}</span>
          </div>
        )}

        {/* Tenant Details or Vacant Message */}
        {unit.occupancy_status === 'OCCUPIED' ? (
          <div className="space-y-1.5 my-2.5">
            <div className="text-base font-bold text-slate-900 leading-snug">
              {unit.tenant_name}
            </div>
            <div className="flex items-center gap-1.5 text-sm text-slate-700">
              <Phone className="w-3.5 h-3.5 text-slate-500" />
              <span>{unit.tenant_mobile}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-black/10 text-sm">
              <div>
                <div className="text-xs text-slate-600">{t('monthlyRent')}</div>
                <div className="font-bold text-slate-900">
                  {formatBDT(unit.tenant_monthly_rent ?? unit.monthly_rent, lang)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-600">{t('remaining')}</div>
                <div
                  className={`font-extrabold ${
                    unit.totalOutstanding > 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {formatBDT(unit.totalOutstanding, lang)}
                </div>
              </div>
            </div>

            {unit.previousMonthsDue > 0 && (
              <div className="text-xs font-semibold text-rose-800 bg-rose-100/80 px-2 py-1 rounded-md">
                {t('prevMonthDue')}: {formatBDT(unit.previousMonthsDue, lang)}
              </div>
            )}
          </div>
        ) : (
          <div className="my-4 py-3 text-center rounded-xl bg-white/70 border border-dashed border-slate-300">
            <div className="text-sm font-semibold text-slate-600">
              {unit.unit_type === 'COMMERCIAL' ? t('commercial') : t('residential')}
            </div>
            <div className="text-base font-bold text-slate-800 mt-0.5">
              {formatBDT(unit.monthly_rent, lang)} / {lang === 'bn' ? 'মাস' : 'mo'}
            </div>
          </div>
        )}
      </div>

      {/* Big Cashier-Friendly Action Buttons */}
      <div className="pt-2 flex gap-2">
        {unit.occupancy_status === 'OCCUPIED' ? (
          <>
            <button
              onClick={() => onCollectRent(unit)}
              className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm shadow-xs transition"
            >
              <Wallet className="w-4 h-4" />
              <span>{t('collectRentBtn')}</span>
            </button>
            <button
              onClick={() => onViewTenant(unit)}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold text-sm transition"
            >
              {t('viewLedger')}
            </button>
          </>
        ) : (
          <button
            onClick={() => onAssignTenant(unit)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-sm transition"
          >
            + {t('addTenant')}
          </button>
        )}
      </div>
    </div>
  );
}
