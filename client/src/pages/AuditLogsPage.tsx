import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Search } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDateStr } from '../utils/format';
import { LoadingIndicator } from '../components/LoadingIndicator';

interface AuditRow {
  id: number;
  user_name: string;
  user_role: string;
  action: string;
  entity_type: string;
  property_name: string | null;
  tenant_name: string | null;
  previous_value: string | null;
  new_value: string | null;
  audit_date: string;
  audit_time: string;
}

export function AuditLogsPage() {
  const { selectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();

  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedPropertyId !== 'ALL') params.set('propertyId', String(selectedPropertyId));
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{ logs: AuditRow[] }>(`/audit?${params.toString()}`);
      setLogs(res.logs);
    } finally {
      setLoading(false);
    }
  }, [selectedPropertyId, search]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
        <ClipboardList className="w-7 h-7 text-teal-700" />
        {t('navAudit')}
      </h1>

      <div className="relative w-full sm:w-96">
        <Search className="w-5 h-5 text-slate-400 absolute left-3 top-3" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="w-full h-11 pl-10 pr-4 rounded-xl border-2 border-slate-200 bg-white text-sm"
        />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-xs sm:text-sm text-left min-w-[960px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">{t('date')} / {t('time')}</th>
              <th className="p-3">User</th>
              <th className="p-3">Action</th>
              <th className="p-3">{t('property')} / {t('tenant')}</th>
              <th className="p-3">Previous Value</th>
              <th className="p-3">New Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="p-4">
                  <LoadingIndicator size="sm" />
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500">
                  {t('noRecords')}
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50 align-top">
                  <td className="p-3 whitespace-nowrap">
                    <div className="font-bold">{formatDateStr(l.audit_date, lang)}</div>
                    <div className="text-xs text-slate-500">{l.audit_time}</div>
                  </td>
                  <td className="p-3">
                    <div className="font-bold">{l.user_name}</div>
                    <div className="text-[11px] text-slate-500">{l.user_role}</div>
                  </td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-900 font-mono text-xs font-bold">
                      {l.action}
                    </span>
                  </td>
                  <td className="p-3">
                    <div className="font-semibold">{l.property_name || '—'}</div>
                    {l.tenant_name && <div className="text-xs text-slate-600">{l.tenant_name}</div>}
                  </td>
                  <td className="p-3 max-w-[240px]">
                    {l.previous_value ? (
                      <pre className="text-[11px] bg-slate-50 p-1.5 rounded border border-slate-200 overflow-x-auto whitespace-pre-wrap break-all">
                        {l.previous_value.slice(0, 220)}
                      </pre>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="p-3 max-w-[260px]">
                    {l.new_value ? (
                      <pre className="text-[11px] bg-emerald-50/50 p-1.5 rounded border border-emerald-200 overflow-x-auto whitespace-pre-wrap break-all">
                        {l.new_value.slice(0, 220)}
                      </pre>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
