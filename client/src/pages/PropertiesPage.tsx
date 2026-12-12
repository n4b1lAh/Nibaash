import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Edit3, History, Plus, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { ElectricityMode, PropertyItem, UnitItem } from '../types';
import { formatBDT, formatDateStr } from '../utils/format';

interface VacancyRecord {
  id: number;
  previous_tenant_name: string | null;
  move_out_date: string | null;
  new_tenant_name: string | null;
  move_in_date: string | null;
  vacancy_days: number | null;
  is_currently_vacant: boolean;
}

interface UnitItemWithActive extends UnitItem {
  is_active?: number;
}

export function PropertiesPage() {
  const { refreshProperties } = useAuth();
  const { lang, t } = useLanguage();

  const [properties, setProperties] = useState<PropertyItem[]>([]);
  const [units, setUnits] = useState<UnitItemWithActive[]>([]);
  const [selectedProp, setSelectedProp] = useState<number | null>(null);

  // Add Property Form
  const [propName, setPropName] = useState('');
  const [propAddress, setPropAddress] = useState('');
  const [propDesc, setPropDesc] = useState('');

  // Edit Property Modal
  const [editingProp, setEditingProp] = useState<PropertyItem | null>(null);
  const [editPropName, setEditPropName] = useState('');
  const [editPropAddress, setEditPropAddress] = useState('');
  const [editPropDesc, setEditPropDesc] = useState('');

  // Add Unit Form
  const [unitNum, setUnitNum] = useState('');
  const [unitType, setUnitType] = useState<'RESIDENTIAL' | 'COMMERCIAL'>('RESIDENTIAL');
  const [floor, setFloor] = useState('');
  const [rent, setRent] = useState('');
  const [elecMode, setElecMode] = useState<ElectricityMode>('NONE');
  const [fixedElec, setFixedElec] = useState('0');
  const [meterRate, setMeterRate] = useState('10');

  // Edit Unit Modal
  const [editingUnit, setEditingUnit] = useState<UnitItemWithActive | null>(null);
  const [editUnitNum, setEditUnitNum] = useState('');
  const [editUnitType, setEditUnitType] = useState<'RESIDENTIAL' | 'COMMERCIAL'>('RESIDENTIAL');
  const [editFloor, setEditFloor] = useState('');
  const [editRent, setEditRent] = useState('');
  const [editElecMode, setEditElecMode] = useState<ElectricityMode>('NONE');
  const [editFixedElec, setEditFixedElec] = useState('0');
  const [editMeterRate, setEditMeterRate] = useState('10');

  // Vacancy History Modal
  const [vacancyModal, setVacancyModal] = useState<{
    unitNumber: string;
    history: VacancyRecord[];
  } | null>(null);

  const loadAll = useCallback(async () => {
    const [pRes, uRes] = await Promise.all([
      apiRequest<{ properties: PropertyItem[] }>('/properties?includeInactive=true'),
      apiRequest<{ units: UnitItemWithActive[] }>('/units?includeInactive=true'),
    ]);
    setProperties(pRes.properties);
    setUnits(uRes.units);
    setSelectedProp((prev) => {
      if (prev && pRes.properties.some((p) => p.id === prev)) return prev;
      return pRes.properties[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/properties', {
        method: 'POST',
        body: JSON.stringify({
          name: propName.trim(),
          address: propAddress.trim(),
          description: propDesc.trim(),
        }),
      });
      setPropName('');
      setPropAddress('');
      setPropDesc('');
      await loadAll();
      await refreshProperties();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to create property');
    }
  };

  const openEditProperty = (p: PropertyItem) => {
    setEditingProp(p);
    setEditPropName(p.name);
    setEditPropAddress(p.address);
    setEditPropDesc(p.description || '');
  };

  const handleSaveEditProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProp) return;
    try {
      await apiRequest(`/properties/${editingProp.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editPropName.trim(),
          address: editPropAddress.trim(),
          description: editPropDesc.trim(),
        }),
      });
      setEditingProp(null);
      await loadAll();
      await refreshProperties();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update property');
    }
  };

  const handleToggleProperty = async (p: PropertyItem) => {
    await apiRequest(`/properties/${p.id}`, {
      method: 'PUT',
      body: JSON.stringify({ isActive: !p.is_active }),
    });
    await loadAll();
    await refreshProperties();
  };

  const handleDeleteProperty = async (p: PropertyItem) => {
    const confirmed = window.confirm(
      lang === 'bn'
        ? `আপনি কি "${p.name}" প্রপার্টিটি মুছে ফেলতে চান? (কোনো আর্থিক বা ভাড়াটিয়ার রেকর্ড না থাকলে এটি সম্পূর্ণ মুছে যাবে।)`
        : `Delete property "${p.name}"? (If it has no tenant or financial history, it will be permanently deleted.)`
    );
    if (!confirmed) return;

    try {
      await apiRequest(`/properties/${p.id}`, { method: 'DELETE' });
      await loadAll();
      await refreshProperties();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete property';
      if (msg.includes('Deactivate') && p.is_active) {
        const wantDeactivate = window.confirm(
          `${msg}\n\n${
            lang === 'bn'
              ? 'আপনি কি এখনই এটি নিষ্ক্রিয় (Deactivate) করতে চান?'
              : 'Would you like to Deactivate this property instead?'
          }`
        );
        if (wantDeactivate) {
          await handleToggleProperty(p);
        }
      } else {
        alert(msg);
      }
    }
  };

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProp) return;
    try {
      await apiRequest('/units', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: selectedProp,
          unitNumber: unitNum.trim(),
          unitType,
          floor: floor.trim(),
          monthlyRent: Number(rent),
          electricityMode: elecMode,
          fixedElectricityAmount: Number(fixedElec || 0),
          meterRatePerUnit: Number(meterRate || 0),
        }),
      });
      setUnitNum('');
      setFloor('');
      setRent('');
      await loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to create unit');
    }
  };

  const openEditUnit = (u: UnitItemWithActive) => {
    setEditingUnit(u);
    setEditUnitNum(u.unit_number);
    setEditUnitType(u.unit_type);
    setEditFloor(u.floor || '');
    setEditRent(String(u.monthly_rent));
    setEditElecMode(u.electricity_mode);
    setEditFixedElec(String(u.fixed_electricity_amount || 0));
    setEditMeterRate(String(u.meter_rate_per_unit || 10));
  };

  const handleSaveEditUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUnit) return;
    try {
      await apiRequest(`/units/${editingUnit.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          unitNumber: editUnitNum.trim(),
          unitType: editUnitType,
          floor: editFloor.trim(),
          monthlyRent: Number(editRent),
          electricityMode: editElecMode,
          fixedElectricityAmount: Number(editFixedElec || 0),
          meterRatePerUnit: Number(editMeterRate || 0),
        }),
      });
      setEditingUnit(null);
      await loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update unit');
    }
  };

  const handleToggleUnitActive = async (u: UnitItemWithActive) => {
    await apiRequest(`/units/${u.id}`, {
      method: 'PUT',
      body: JSON.stringify({ isActive: !(u.is_active ?? 1) }),
    });
    await loadAll();
  };

  const handleDeleteUnit = async (u: UnitItemWithActive) => {
    const confirmed = window.confirm(
      lang === 'bn'
        ? `আপনি কি "${u.unit_number}" রুম/দোকানটি মুছে ফেলতে চান?`
        : `Delete room/shop "${u.unit_number}"?`
    );
    if (!confirmed) return;

    try {
      await apiRequest(`/units/${u.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete unit';
      if (msg.includes('Deactivate') && (u.is_active ?? 1)) {
        const wantDeactivate = window.confirm(
          `${msg}\n\n${
            lang === 'bn'
              ? 'আপনি কি এখনই এটি নিষ্ক্রিয় (Deactivate) করতে চান?'
              : 'Would you like to Deactivate this unit instead?'
          }`
        );
        if (wantDeactivate) {
          await handleToggleUnitActive(u);
        }
      } else {
        alert(msg);
      }
    }
  };

  const openVacancyHistory = async (u: UnitItem) => {
    const res = await apiRequest<{ history: VacancyRecord[] }>(`/units/${u.id}/vacancy-history`);
    setVacancyModal({ unitNumber: `${u.property_name} — ${u.unit_number}`, history: res.history });
  };

  const visibleUnits = selectedProp ? units.filter((u) => u.property_id === selectedProp) : units;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
        <Building2 className="w-7 h-7 text-teal-700" />
        {t('navProperties')}
      </h1>

      {/* Properties List + Add Property */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h2 className="font-extrabold text-slate-900">{t('totalProperties')}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {properties.map((p) => (
              <div
                key={p.id}
                onClick={() => setSelectedProp(p.id)}
                className={`cursor-pointer p-4 rounded-xl border-2 transition ${
                  selectedProp === p.id
                    ? 'border-teal-600 bg-teal-50/50'
                    : 'border-slate-200 hover:border-slate-300'
                } ${!p.is_active ? 'opacity-60' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-slate-900 truncate">{p.name}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{p.address}</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleProperty(p);
                    }}
                    className={`text-[11px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                      p.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {p.is_active ? 'ACTIVE' : 'INACTIVE'}
                  </button>
                </div>

                <div className="text-xs text-slate-600 mt-2.5 flex justify-between border-t border-slate-200 pt-2">
                  <span>
                    {t('occupiedUnits')}: <strong>{p.occupied_units ?? 0}</strong> /{' '}
                    {p.total_units ?? 0}
                  </span>
                  <span>
                    {t('cashierRole')}: <strong>{p.assigned_cashiers || '—'}</strong>
                  </span>
                </div>

                {/* Edit & Delete Property Buttons */}
                <div
                  className="flex gap-2 mt-3 pt-2 border-t border-slate-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => openEditProperty(p)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'এডিট' : 'Edit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteProperty(p)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'মুছুন' : 'Delete'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Add Property Form */}
        <form
          onSubmit={handleAddProperty}
          className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
        >
          <h2 className="font-extrabold text-slate-900 flex items-center gap-1.5">
            <Plus className="w-5 h-5 text-teal-700" />
            {lang === 'bn' ? 'নতুন প্রপার্টি যোগ করুন' : 'Add New Property'}
          </h2>
          <div>
            <label className="block text-xs font-bold mb-1">
              {lang === 'bn' ? 'প্রপার্টির নাম *' : 'Property Name *'}
            </label>
            <input
              type="text"
              required
              value={propName}
              onChange={(e) => setPropName(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">
              {lang === 'bn' ? 'ঠিকানা *' : 'Address *'}
            </label>
            <input
              type="text"
              required
              value={propAddress}
              onChange={(e) => setPropAddress(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t('description')}</label>
            <input
              type="text"
              value={propDesc}
              onChange={(e) => setPropDesc(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300"
            />
          </div>
          <button
            type="submit"
            className="w-full h-11 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold"
          >
            {t('save')}
          </button>
        </form>
      </div>

      {/* Units for Selected Property */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900">
          {lang === 'bn' ? 'রুম ও দোকান তালিকা' : 'Rooms & Commercial Shops'}
        </h2>

        <form
          onSubmit={handleAddUnit}
          className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200 items-end"
        >
          <div>
            <label className="block text-xs font-bold mb-1">{t('unitNo')} *</label>
            <input
              type="text"
              required
              value={unitNum}
              onChange={(e) => setUnitNum(e.target.value)}
              placeholder="Flat-4A / Shop-3"
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{lang === 'bn' ? 'ধরন' : 'Type'}</label>
            <select
              value={unitType}
              onChange={(e) => setUnitType(e.target.value as 'RESIDENTIAL' | 'COMMERCIAL')}
              className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white text-sm"
            >
              <option value="RESIDENTIAL">{t('residential')}</option>
              <option value="COMMERCIAL">{t('commercial')}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{lang === 'bn' ? 'তলা *' : 'Floor *'}</label>
            <input
              type="text"
              required
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
              placeholder={lang === 'bn' ? 'যেমন: 1st, 2nd, Ground' : 'e.g. Ground, 1st, 2nd'}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t('monthlyRent')} *</label>
            <input
              type="number"
              required
              min="0"
              value={rent}
              onChange={(e) => setRent(e.target.value)}
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t('electricitySetting')}</label>
            <select
              value={elecMode}
              onChange={(e) => setElecMode(e.target.value as ElectricityMode)}
              className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white text-sm"
            >
              <option value="INCLUDED">{t('elecIncluded')}</option>
              <option value="FIXED">{t('elecFixed')}</option>
              <option value="METER">{t('elecMeter')}</option>
              <option value="NONE">{t('elecNone')}</option>
            </select>
          </div>
          {elecMode === 'FIXED' ? (
            <div>
              <label className="block text-xs font-bold mb-1">Fixed (BDT)</label>
              <input
                type="number"
                value={fixedElec}
                onChange={(e) => setFixedElec(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
          ) : elecMode === 'METER' ? (
            <div>
              <label className="block text-xs font-bold mb-1">Rate/Unit</label>
              <input
                type="number"
                value={meterRate}
                onChange={(e) => setMeterRate(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
          ) : (
            <div />
          )}
          <button
            type="submit"
            className="col-span-2 sm:col-span-1 h-10 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm"
          >
            + {lang === 'bn' ? 'রুম যোগ করুন' : 'Add Unit'}
          </button>
        </form>

        {/* Mobile Modern-Classic Unit Cards (Zero Horizontal Scroll!) */}
        <div className="md:hidden space-y-3">
          {visibleUnits.map((u) => {
            const isActive = (u.is_active ?? 1) === 1;
            return (
              <div
                key={u.id}
                className={`rounded-2xl border p-4 shadow-2xs space-y-3 ${
                  !isActive
                    ? 'bg-slate-50 border-slate-200 opacity-65'
                    : 'bg-white border-slate-200/90'
                }`}
              >
                {/* Top Row: Unit Number + Type/Floor | Status Pill */}
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-extrabold text-slate-900">
                        {u.unit_number}
                      </span>
                      {!isActive && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-300 text-slate-700 font-bold">
                          INACTIVE
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {u.unit_type === 'COMMERCIAL' ? t('commercial') : t('residential')}
                      {u.floor ? ` • ${u.floor}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full shrink-0 ${
                      u.occupancy_status === 'OCCUPIED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {u.occupancy_status}
                  </span>
                </div>

                {/* Rent + Electricity + Tenant Strip */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                    <div className="text-[10px] font-bold text-slate-500">{t('monthlyRent')}</div>
                    <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                      {formatBDT(u.monthly_rent, lang)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                    <div className="text-[10px] font-bold text-slate-500">
                      {lang === 'bn' ? 'বিদ্যুৎ বিল' : 'Electricity'}
                    </div>
                    <div className="text-sm font-extrabold text-slate-800 mt-0.5">
                      {u.electricity_mode}
                    </div>
                  </div>
                </div>

                {u.tenant_name && (
                  <div className="text-xs bg-teal-50/70 border border-teal-100 px-3 py-2 rounded-xl text-teal-950 font-bold">
                    {t('tenant')}: {u.tenant_name}
                  </div>
                )}

                {/* Action Row */}
                <div className="flex gap-2 pt-0.5">
                  <button
                    onClick={() => openEditUnit(u)}
                    className="flex-1 h-10 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold flex items-center justify-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'এডিট' : 'Edit'}
                  </button>
                  {!isActive ? (
                    <button
                      onClick={() => handleToggleUnitActive(u)}
                      className="flex-1 h-10 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-extrabold"
                    >
                      {lang === 'bn' ? 'সক্রিয় করুন' : 'Activate'}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleDeleteUnit(u)}
                      className="flex-1 h-10 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-extrabold flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {lang === 'bn' ? 'মুছুন' : 'Delete'}
                    </button>
                  )}
                  <button
                    onClick={() => openVacancyHistory(u)}
                    className="h-10 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center"
                    title={t('vacancyHistory')}
                  >
                    <History className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop Units Table (Unchanged!) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[880px]">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th className="p-3">{t('unitNo')}</th>
                <th className="p-3">{lang === 'bn' ? 'ধরন / তলা' : 'Type / Floor'}</th>
                <th className="p-3 text-right">{t('monthlyRent')}</th>
                <th className="p-3">{t('electricitySetting')}</th>
                <th className="p-3">{t('status')}</th>
                <th className="p-3">{t('tenant')}</th>
                <th className="p-3 text-center">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleUnits.map((u) => {
                const isActive = (u.is_active ?? 1) === 1;
                return (
                  <tr key={u.id} className={!isActive ? 'opacity-55 bg-slate-50' : 'hover:bg-slate-50'}>
                    <td className="p-3 font-extrabold">
                      {u.unit_number}
                      {!isActive && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-slate-300 text-slate-700">
                          INACTIVE
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      {u.unit_type} {u.floor ? `(${u.floor})` : ''}
                    </td>
                    <td className="p-3 text-right font-bold">{formatBDT(u.monthly_rent, lang)}</td>
                    <td className="p-3 text-xs">{u.electricity_mode}</td>
                    <td className="p-3">
                      <span
                        className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${
                          u.occupancy_status === 'OCCUPIED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {u.occupancy_status}
                      </span>
                    </td>
                    <td className="p-3 font-semibold">{u.tenant_name || '—'}</td>
                    <td className="p-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => openEditUnit(u)}
                          className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          {lang === 'bn' ? 'এডিট' : 'Edit'}
                        </button>
                        {!isActive ? (
                          <button
                            onClick={() => handleToggleUnitActive(u)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold"
                          >
                            {lang === 'bn' ? 'সক্রিয় করুন' : 'Activate'}
                          </button>
                        ) : (
                          <button
                            onClick={() => handleDeleteUnit(u)}
                            className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {lang === 'bn' ? 'মুছুন' : 'Delete'}
                          </button>
                        )}
                        <button
                          onClick={() => openVacancyHistory(u)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Property Modal */}
      {editingProp && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingProp(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveEditProperty}
            className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {lang === 'bn' ? 'প্রপার্টি এডিট করুন' : 'Edit Property'}
              </h3>
              <button type="button" onClick={() => setEditingProp(null)} className="p-1.5 rounded-lg bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">
                {lang === 'bn' ? 'প্রপার্টির নাম *' : 'Property Name *'}
              </label>
              <input
                type="text"
                required
                value={editPropName}
                onChange={(e) => setEditPropName(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300"
              />
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">
                {lang === 'bn' ? 'ঠিকানা *' : 'Address *'}
              </label>
              <input
                type="text"
                required
                value={editPropAddress}
                onChange={(e) => setEditPropAddress(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-sm font-bold mb-1">{t('description')}</label>
              <input
                type="text"
                value={editPropDesc}
                onChange={(e) => setEditPropDesc(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingProp(null)}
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

      {/* Edit Unit Modal */}
      {editingUnit && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingUnit(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveEditUnit}
            className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">
                {lang === 'bn' ? 'রুম / দোকান এডিট করুন' : 'Edit Room / Shop'}
              </h3>
              <button type="button" onClick={() => setEditingUnit(null)} className="p-1.5 rounded-lg bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{t('unitNo')} *</label>
                <input
                  type="text"
                  required
                  value={editUnitNum}
                  onChange={(e) => setEditUnitNum(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'bn' ? 'তলা *' : 'Floor *'}</label>
                <input
                  type="text"
                  required
                  value={editFloor}
                  onChange={(e) => setEditFloor(e.target.value)}
                  placeholder={lang === 'bn' ? 'যেমন: 1st, 2nd, Ground' : 'e.g. Ground, 1st, 2nd'}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">{lang === 'bn' ? 'ধরন' : 'Type'}</label>
                <select
                  value={editUnitType}
                  onChange={(e) => setEditUnitType(e.target.value as 'RESIDENTIAL' | 'COMMERCIAL')}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300"
                >
                  <option value="RESIDENTIAL">{t('residential')}</option>
                  <option value="COMMERCIAL">{t('commercial')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t('monthlyRent')} *</label>
                <input
                  type="number"
                  required
                  min="0"
                  value={editRent}
                  onChange={(e) => setEditRent(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-bold"
                />
              </div>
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
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingUnit(null)}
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

      {/* Vacancy History Modal */}
      {vacancyModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setVacancyModal(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <h3 className="font-bold text-lg">
                {t('vacancyHistory')} — {vacancyModal.unitNumber}
              </h3>
              <button onClick={() => setVacancyModal(null)} className="p-1.5 rounded-lg bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5">
              {vacancyModal.history.length === 0 ? (
                <div className="text-center text-slate-500 py-6">{t('noRecords')}</div>
              ) : (
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="p-2.5">Previous Tenant</th>
                      <th className="p-2.5">{t('moveOutDate')}</th>
                      <th className="p-2.5">New Tenant</th>
                      <th className="p-2.5">{t('moveInDate')}</th>
                      <th className="p-2.5 text-right">Vacancy Days</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vacancyModal.history.map((h) => (
                      <tr key={h.id}>
                        <td className="p-2.5 font-semibold">{h.previous_tenant_name || '—'}</td>
                        <td className="p-2.5">{formatDateStr(h.move_out_date, lang)}</td>
                        <td className="p-2.5 font-semibold">
                          {h.new_tenant_name || (h.is_currently_vacant ? 'Currently Vacant' : '—')}
                        </td>
                        <td className="p-2.5">{formatDateStr(h.move_in_date, lang)}</td>
                        <td className="p-2.5 text-right font-extrabold">
                          {h.vacancy_days ?? 0} {lang === 'bn' ? 'দিন' : 'days'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
