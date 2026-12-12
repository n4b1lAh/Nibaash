import React, { useCallback, useEffect, useState } from 'react';
import { FolderOpen, Plus, Tag, Trash2, Wallet, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { formatBDT, formatDateStr } from '../utils/format';
import { LoadingIndicator } from '../components/LoadingIndicator';

interface ExpenseRow {
  id: number;
  property_id: number;
  property_name: string;
  category: string;
  description: string;
  staff_name: string;
  amount: number;
  expense_date: string;
  expense_time: string;
  entered_by_name: string;
}

interface ExpenseCategory {
  id: number;
  name: string;
  is_default: number;
}

export function ExpensesPage() {
  const { properties, selectedPropertyId } = useAuth();
  const { lang, t } = useLanguage();

  const [tab, setTab] = useState<'ALL' | 'SALARY'>('ALL');
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [summary, setSummary] = useState({ totalAmount: 0, salaryTotal: 0, operatingTotal: 0 });
  const [loading, setLoading] = useState(true);

  const [propId, setPropId] = useState<number>(() =>
    selectedPropertyId !== 'ALL' ? selectedPropertyId : properties[0]?.id || 1
  );
  const [category, setCategory] = useState('MAINTENANCE');
  const [staffName, setStaffName] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  // Custom Category Modal / Inline Creator
  const [showCustomCatModal, setShowCustomCatModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [addingCat, setAddingCat] = useState(false);

  useEffect(() => {
    if (selectedPropertyId !== 'ALL') {
      setPropId(selectedPropertyId);
    } else if (properties.length > 0 && !propId) {
      setPropId(properties[0].id);
    }
  }, [selectedPropertyId, properties, propId]);

  useEffect(() => {
    if (tab === 'SALARY') setCategory('SALARY');
  }, [tab]);

  const loadCategories = useCallback(async () => {
    const res = await apiRequest<{ categories: ExpenseCategory[] }>('/expenses/categories');
    setCategories(res.categories);
  }, []);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedPropertyId !== 'ALL') params.set('propertyId', String(selectedPropertyId));
      if (tab === 'SALARY') params.set('category', 'SALARY');
      const res = await apiRequest<{
        expenses: ExpenseRow[];
        summary: { totalAmount: number; salaryTotal: number; operatingTotal: number };
      }>(`/expenses?${params.toString()}`);
      setExpenses(res.expenses);
      setSummary(res.summary);
    } finally {
      setLoading(false);
    }
  }, [selectedPropertyId, tab]);

  useEffect(() => {
    loadCategories();
    loadExpenses();
  }, [loadCategories, loadExpenses]);

  const getCategoryLabel = (catName: string): string => {
    switch (catName) {
      case 'SALARY':
        return t('catSalary');
      case 'MAINTENANCE':
        return t('catMaintenance');
      case 'REPAIR':
        return t('catRepair');
      case 'CLEANING':
        return t('catCleaning');
      case 'PLUMBING':
        return t('catPlumbing');
      case 'OTHER':
        return t('catOther');
      default:
        return catName;
    }
  };

  const handleCategorySelect = (val: string) => {
    if (val === '__ADD_CUSTOM__') {
      setNewCatName('');
      setShowCustomCatModal(true);
    } else {
      setCategory(val);
    }
  };

  const handleAddCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setAddingCat(true);
    try {
      const res = await apiRequest<{ category: ExpenseCategory }>('/expenses/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim() }),
      });
      await loadCategories();
      setCategory(res.category.name);
      setNewCatName('');
      setShowCustomCatModal(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to add category');
    } finally {
      setAddingCat(false);
    }
  };

  const handleDeleteCustomCategory = async (cat: ExpenseCategory) => {
    const confirmed = window.confirm(
      lang === 'bn'
        ? `"${cat.name}" ক্যাটাগরিটি মুছে ফেলতে চান?`
        : `Delete custom category "${cat.name}"?`
    );
    if (!confirmed) return;
    try {
      await apiRequest(`/expenses/categories/${cat.id}`, { method: 'DELETE' });
      if (category === cat.name) setCategory('MAINTENANCE');
      await loadCategories();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not delete category');
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/expenses', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: propId,
          category,
          staffName: category === 'SALARY' ? staffName.trim() : '',
          description: description.trim(),
          amount: Number(amount),
        }),
      });
      setDescription('');
      setStaffName('');
      setAmount('');
      await loadExpenses();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save expense');
    } finally {
      setSaving(false);
    }
  };

  const customCategories = categories.filter((c) => c.is_default === 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <Wallet className="w-7 h-7 text-amber-700" />
          {t('navExpenses')}
        </h1>

        {/* Dedicated Salary Expenses Folder Tab + Custom Category Button */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setTab('ALL')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm ${tab === 'ALL'
              ? 'bg-teal-700 text-white'
              : 'bg-white border border-slate-300 text-slate-700'
              }`}
          >
            {t('allExpenses')}
          </button>
          <button
            onClick={() => setTab('SALARY')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-1.5 ${tab === 'SALARY'
              ? 'bg-amber-600 text-white'
              : 'bg-amber-50 border border-amber-300 text-amber-950'
              }`}
          >
            <FolderOpen className="w-4 h-4" />
            {t('salaryFolder')}
          </button>
          <button
            type="button"
            onClick={() => {
              setNewCatName('');
              setShowCustomCatModal(true);
            }}
            className="px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 text-indigo-900"
          >
            <Tag className="w-4 h-4" />
            {lang === 'bn' ? '+ কাস্টম ক্যাটাগরি' : '+ Custom Category'}
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-slate-200">
          <div className="text-xs font-bold text-slate-500">{t('allExpenses')}</div>
          <div className="text-2xl font-extrabold text-slate-900">
            {formatBDT(summary.totalAmount, lang)}
          </div>
        </div>
        <div className="bg-amber-50 rounded-2xl p-4 border border-amber-200">
          <div className="text-xs font-bold text-amber-800">{t('salaryExpenses')}</div>
          <div className="text-2xl font-extrabold text-amber-950">
            {formatBDT(summary.salaryTotal, lang)}
          </div>
        </div>
        <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200">
          <div className="text-xs font-bold text-slate-600">
            {lang === 'bn' ? 'অন্যান্য পরিচালনা খরচ' : 'Operating / Maintenance'}
          </div>
          <div className="text-2xl font-extrabold text-slate-900">
            {formatBDT(summary.operatingTotal, lang)}
          </div>
        </div>
      </div>

      {/* Add Expense Form */}
      <form
        onSubmit={handleAdd}
        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
      >
        <h2 className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <Plus className="w-5 h-5 text-teal-700" />
          {t('addExpense')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-bold mb-1">{t('property')} *</label>
            <select
              value={propId}
              onChange={(e) => setPropId(Number(e.target.value))}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 font-semibold"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t('category')} *</label>
            <select
              value={category}
              onChange={(e) => handleCategorySelect(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 font-semibold"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {getCategoryLabel(c.name)}
                </option>
              ))}
              <option value="__ADD_CUSTOM__">
                {lang === 'bn' ? '+ নতুন কাস্টম ক্যাটাগরি যোগ করুন...' : '+ Add Custom Category...'}
              </option>
            </select>
          </div>
          {category === 'SALARY' && (
            <div>
              <label className="block text-xs font-bold mb-1">{t('staffName')}</label>
              <input
                type="text"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder={lang === 'bn' ? 'কর্মচারীর নাম' : 'Guard / Caretaker name'}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>
          )}
          <div className={category === 'SALARY' ? '' : 'lg:col-span-2'}>
            <label className="block text-xs font-bold mb-1">{t('description')} *</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">{t('amount')} *</label>
            <input
              type="number"
              required
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-extrabold"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="h-11 px-6 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold"
        >
          {saving ? t('loading') : t('save')}
        </button>
      </form>

      {/* Expense Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-sm text-left min-w-[820px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">{t('date')} / {t('time')}</th>
              <th className="p-3">{t('property')}</th>
              <th className="p-3">{t('category')}</th>
              <th className="p-3">{t('staffName')}</th>
              <th className="p-3">{t('description')}</th>
              <th className="p-3 text-right">{t('amount')}</th>
              <th className="p-3">{lang === 'bn' ? 'এন্ট্রি' : 'Entered By'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="p-4">
                  <LoadingIndicator size="sm" />
                </td>
              </tr>
            ) : expenses.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">
                  {t('noRecords')}
                </td>
              </tr>
            ) : (
              expenses.map((ex) => (
                <tr key={ex.id} className="hover:bg-slate-50">
                  <td className="p-3">
                    {formatDateStr(ex.expense_date, lang)} {ex.expense_time}
                  </td>
                  <td className="p-3 font-semibold">{ex.property_name}</td>
                  <td className="p-3">
                    <span
                      className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${ex.category === 'SALARY'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-slate-100 text-slate-800'
                        }`}
                    >
                      {getCategoryLabel(ex.category)}
                    </span>
                  </td>
                  <td className="p-3">{ex.staff_name || '—'}</td>
                  <td className="p-3">{ex.description}</td>
                  <td className="p-3 text-right font-extrabold text-rose-700">
                    {formatBDT(ex.amount, lang)}
                  </td>
                  <td className="p-3 text-xs text-slate-600">{ex.entered_by_name}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Manage Custom Categories Modal */}
      {showCustomCatModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCustomCatModal(false);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold flex items-center gap-2">
                <Tag className="w-5 h-5 text-indigo-700" />
                {lang === 'bn' ? 'কাস্টম খরচের ক্যাটাগরি যোগ করুন' : 'Add Custom Expense Category'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomCatModal(false)}
                className="p-1.5 rounded-lg bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddCustomCategory} className="space-y-3">
              <div>
                <label className="block text-sm font-bold mb-1">
                  {lang === 'bn' ? 'নতুন ক্যাটাগরির নাম (বাংলা বা ইংরেজি) *' : 'New Category Name (English or Bangla) *'}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder={lang === 'bn' ? 'যেমন: জেনারেটর তেল, পানির বিল, গ্যাস বিল' : 'e.g. Generator Fuel, Water Bill, Security'}
                  className="w-full h-11 px-3 rounded-xl border-2 border-indigo-300 font-semibold"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomCatModal(false)}
                  className="h-11 px-4 rounded-xl bg-slate-100 font-bold"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={addingCat}
                  className="flex-1 h-11 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold"
                >
                  {addingCat ? t('loading') : lang === 'bn' ? 'ক্যাটাগরি যোগ করুন' : 'Add Category'}
                </button>
              </div>
            </form>

            {customCategories.length > 0 && (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="text-xs font-extrabold uppercase text-slate-500">
                  {lang === 'bn' ? 'আপনার যোগ করা কাস্টম ক্যাটাগরি' : 'Your Custom Categories'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {customCategories.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs font-bold"
                    >
                      <span>{c.name}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomCategory(c)}
                        className="text-rose-600 hover:text-rose-800"
                        title={lang === 'bn' ? 'মুছুন' : 'Delete'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
