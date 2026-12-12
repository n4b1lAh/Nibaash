import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';

interface UserRow {
  id: number;
  username: string;
  visible_password: string;
  full_name: string;
  role: 'ADMIN' | 'CASHIER';
  assigned_property_id: number | null;
  assigned_property_name: string | null;
  is_active: number;
}

export function UsersPage() {
  const { user: currentUser, properties } = useAuth();
  const { lang, t } = useLanguage();

  const [users, setUsers] = useState<UserRow[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(true);
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'CASHIER' | 'ADMIN'>('CASHIER');
  const [assignedPropId, setAssignedPropId] = useState<string>(
    properties[0] ? String(properties[0].id) : ''
  );

  // Per-row password visibility & copied feedback
  const [visibleRowIds, setVisibleRowIds] = useState<Record<number, boolean>>({});
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Newly created account credential card (easy for Admin to copy & share!)
  const [justCreated, setJustCreated] = useState<UserRow | null>(null);

  // Edit user / Reset password modal
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editPropId, setEditPropId] = useState('');
  const [editPassword, setEditPassword] = useState('');

  useEffect(() => {
    if (!assignedPropId && properties.length > 0) {
      setAssignedPropId(String(properties[0].id));
    }
  }, [properties, assignedPropId]);

  const loadUsers = useCallback(async () => {
    const res = await apiRequest<{ users: UserRow[] }>('/users');
    setUsers(res.users);
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ user: UserRow }>('/users', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          password: password.trim(),
          fullName: fullName.trim(),
          role,
          assignedPropertyId: role === 'CASHIER' ? Number(assignedPropId) : null,
        }),
      });
      setJustCreated(res.user);
      setVisibleRowIds((prev) => ({ ...prev, [res.user.id]: true }));
      setUsername('');
      setPassword('');
      setFullName('');
      await loadUsers();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to create user');
    }
  };

  const toggleActive = async (u: UserRow) => {
    if (u.id === currentUser?.id) return;
    try {
      await apiRequest(`/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !u.is_active }),
      });
      await loadUsers();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Action not allowed');
    }
  };

  const handleDeleteUser = async (u: UserRow) => {
    if (u.id === currentUser?.id) return;
    const confirmed = window.confirm(
      lang === 'bn'
        ? `আপনি কি "${u.full_name}" (${u.username}) অ্যাকাউন্টটি মুছে ফেলতে চান?`
        : `Delete account "${u.full_name}" (${u.username})?`
    );
    if (!confirmed) return;

    try {
      await apiRequest(`/users/${u.id}`, { method: 'DELETE' });
      if (justCreated?.id === u.id) setJustCreated(null);
      await loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete account';
      if (msg.includes('Disable') && u.is_active) {
        const wantDisable = window.confirm(
          `${msg}\n\n${
            lang === 'bn'
              ? 'আপনি কি এখনই অ্যাকাউন্টটি নিষ্ক্রিয় (Disable) করতে চান যাতে সে আর লগইন করতে না পারে?'
              : 'Would you like to Disable this account instead so they can no longer log in?'
          }`
        );
        if (wantDisable) {
          await toggleActive(u);
        }
      } else {
        alert(msg);
      }
    }
  };

  const openEditModal = (u: UserRow) => {
    setEditingUser(u);
    setEditFullName(u.full_name);
    setEditPropId(u.assigned_property_id ? String(u.assigned_property_id) : '');
    setEditPassword('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      await apiRequest(`/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: editFullName.trim(),
          assignedPropertyId:
            editingUser.role === 'CASHIER' ? Number(editPropId) : null,
          password: editPassword.trim() ? editPassword.trim() : undefined,
        }),
      });
      if (editPassword.trim()) {
        setVisibleRowIds((prev) => ({ ...prev, [editingUser.id]: true }));
      }
      setEditingUser(null);
      await loadUsers();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const copyCredentials = async (u: UserRow) => {
    const text = `নিবাস (Nibash) Login (${u.full_name})\nUsername: ${u.username}\nPassword: ${u.visible_password || '(reset password to view)'}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(u.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      alert(text);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="w-7 h-7 text-teal-700" />
            {lang === 'bn' ? 'অ্যাডমিন প্যানেল — ক্যাশিয়ার ও ইউজার' : 'Admin Panel — Cashiers & Users'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
            {lang === 'bn'
              ? 'শুধুমাত্র অ্যাডমিন এই পেজ দেখতে পারবেন। এখান থেকে ক্যাশিয়ার অ্যাকাউন্ট তৈরি করে ইউজারনেম ও পাসওয়ার্ড শেয়ার করুন।'
              : 'Admin-only panel. Create Cashier accounts here and share their username & password directly with them.'}
          </p>
        </div>
      </div>

      {/* Newly Created Account Shareable Banner */}
      {justCreated && (
        <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-400 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="space-y-1">
            <div className="font-extrabold text-emerald-950 text-base">
              {lang === 'bn'
                ? `নতুন অ্যাকাউন্ট তৈরি হয়েছে: ${justCreated.full_name}`
                : `Account Created: ${justCreated.full_name}`}
            </div>
            <div className="text-sm text-emerald-900 flex flex-wrap gap-4 font-mono">
              <span>
                {t('username')}: <strong>{justCreated.username}</strong>
              </span>
              <span>
                {t('password')}: <strong>{justCreated.visible_password}</strong>
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => copyCredentials(justCreated)}
              className="h-10 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm flex items-center gap-1.5"
            >
              {copiedId === justCreated.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedId === justCreated.id
                ? lang === 'bn'
                  ? 'কপি হয়েছে!'
                  : 'Copied!'
                : lang === 'bn'
                  ? 'ইউজারনেম ও পাসওয়ার্ড কপি করুন'
                  : 'Copy Login Info'}
            </button>
            <button
              onClick={() => setJustCreated(null)}
              className="p-2 rounded-xl bg-emerald-100 text-emerald-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Create Cashier / User Form (No Mobile Number!) */}
      <form
        onSubmit={handleCreate}
        className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs"
      >
        <h2 className="font-extrabold text-slate-900 flex items-center gap-1.5">
          <UserPlus className="w-5 h-5 text-teal-700" />
          {lang === 'bn' ? 'নতুন ক্যাশিয়ার বা অ্যাডমিন অ্যাকাউন্ট তৈরি করুন' : 'Create New Cashier / Admin Account'}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              {lang === 'bn' ? 'সম্পূর্ণ নাম *' : 'Full Name *'}
            </label>
            <input
              type="text"
              required
              placeholder={lang === 'bn' ? 'যেমন: রহিম মিয়া' : 'e.g. Rahim Mia'}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">{t('username')} *</label>
            <input
              type="text"
              required
              placeholder="cashier5"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              {t('password')} * ({lang === 'bn' ? 'শুধু অ্যাডমিন দেখবেন' : 'Admin Visible'})
            </label>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                required
                minLength={4}
                placeholder="min 4 chars"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 pl-3 pr-10 rounded-xl border border-slate-300 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                className="absolute right-2.5 top-2.5 p-1 text-slate-500 hover:text-slate-800"
                title="Show / Hide Password"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              {lang === 'bn' ? 'রোল' : 'Role'}
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'CASHIER' | 'ADMIN')}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 font-bold"
            >
              <option value="CASHIER">{t('cashierRole')}</option>
              <option value="ADMIN">{t('adminRole')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              {t('assignedProperty')}
            </label>
            {role === 'CASHIER' ? (
              <select
                required
                value={assignedPropId}
                onChange={(e) => setAssignedPropId(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 font-semibold"
              >
                <option value="">-- {t('assignedProperty')} --</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="h-11 px-3 rounded-xl bg-slate-100 border border-slate-200 flex items-center text-xs font-bold text-slate-600">
                {t('allProperties')}
              </div>
            )}
          </div>
        </div>

        <button
          type="submit"
          className="h-11 px-6 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold shadow-xs"
        >
          + {lang === 'bn' ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create Account'}
        </button>
      </form>

      {/* Mobile Modern-Classic Account Cards (Zero Horizontal Scroll!) */}
      <div className="md:hidden space-y-3">
        {users.map((u) => {
          const isVisible = Boolean(visibleRowIds[u.id]);
          return (
            <div
              key={u.id}
              className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-3"
            >
              {/* Top Row: Name + Role | Status Toggle */}
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-extrabold text-slate-900 leading-snug">
                      {u.full_name}
                    </span>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                        u.role === 'ADMIN'
                          ? 'bg-purple-100 text-purple-900'
                          : 'bg-sky-100 text-sky-900'
                      }`}
                    >
                      {u.role}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">
                    {u.role === 'ADMIN' ? t('allProperties') : u.assigned_property_name || '—'}
                  </div>
                </div>

                {u.id === currentUser?.id ? (
                  <span className="px-2.5 py-1 rounded-lg text-[11px] font-extrabold bg-emerald-100 text-emerald-800 shrink-0">
                    ACTIVE ({lang === 'bn' ? 'আপনি' : 'You'})
                  </span>
                ) : (
                  <button
                    onClick={() => toggleActive(u)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold shrink-0 ${
                      u.is_active
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {u.is_active ? 'ACTIVE' : 'DISABLED'}
                  </button>
                )}
              </div>

              {/* Clean Credentials Box (Username + Admin-Visible Password + Copy) */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-500">{t('username')}</span>
                  <span className="font-mono font-extrabold text-teal-900 text-sm">
                    {u.username}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs pt-1.5 border-t border-slate-200/80">
                  <span className="font-bold text-slate-500">{t('password')}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-extrabold text-slate-900 bg-white border border-slate-200 px-2.5 py-1 rounded-lg">
                      {isVisible ? u.visible_password || '—' : '••••••••'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleRowIds((prev) => ({ ...prev, [u.id]: !prev[u.id] }))
                      }
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700"
                      title={isVisible ? 'Hide password' : 'Show password'}
                    >
                      {isVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyCredentials(u)}
                      className="p-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800"
                      title={lang === 'bn' ? 'কপি করুন' : 'Copy'}
                    >
                      {copiedId === u.id ? (
                        <Check className="w-4 h-4 text-emerald-700" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Bottom Actions */}
              <div className="flex gap-2">
                <button
                  onClick={() => openEditModal(u)}
                  className="flex-1 h-10 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'এডিট / পাসওয়ার্ড' : 'Edit / Password'}
                </button>
                {u.id !== currentUser?.id && (
                  <button
                    onClick={() => handleDeleteUser(u)}
                    className="h-10 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {lang === 'bn' ? 'মুছুন' : 'Delete'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Accounts Table (Unchanged!) */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        <table className="w-full text-sm text-left min-w-[860px]">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase text-slate-600">
            <tr>
              <th className="p-3">{lang === 'bn' ? 'নাম' : 'Full Name'}</th>
              <th className="p-3">{t('username')}</th>
              <th className="p-3">
                {t('password')} ({lang === 'bn' ? 'শুধু অ্যাডমিন' : 'Admin Only'})
              </th>
              <th className="p-3">{lang === 'bn' ? 'রোল' : 'Role'}</th>
              <th className="p-3">{t('assignedProperty')}</th>
              <th className="p-3 text-center">{t('status')}</th>
              <th className="p-3 text-center">{lang === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => {
              const isVisible = Boolean(visibleRowIds[u.id]);
              return (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="p-3 font-bold text-slate-900">{u.full_name}</td>
                  <td className="p-3 font-mono font-bold text-teal-900">{u.username}</td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg min-w-[110px]">
                        {isVisible
                          ? u.visible_password || '—'
                          : '••••••••'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleRowIds((prev) => ({ ...prev, [u.id]: !prev[u.id] }))
                        }
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                        title={isVisible ? 'Hide password' : 'Show password'}
                      >
                        {isVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyCredentials(u)}
                        className="p-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200"
                        title={lang === 'bn' ? 'ইউজারনেম ও পাসওয়ার্ড কপি করুন' : 'Copy Username & Password'}
                      >
                        {copiedId === u.id ? (
                          <Check className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </td>
                  <td className="p-3">
                    <span
                      className={`text-xs font-extrabold px-2 py-0.5 rounded-full ${
                        u.role === 'ADMIN'
                          ? 'bg-purple-100 text-purple-900'
                          : 'bg-sky-100 text-sky-900'
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="p-3">
                    {u.role === 'ADMIN' ? t('allProperties') : u.assigned_property_name || '—'}
                  </td>
                  <td className="p-3 text-center">
                    {u.id === currentUser?.id ? (
                      <span className="px-3 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800">
                        ACTIVE ({lang === 'bn' ? 'আপনি' : 'You'})
                      </span>
                    ) : (
                      <button
                        onClick={() => toggleActive(u)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold ${
                          u.is_active
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-rose-100 text-rose-800 hover:bg-rose-200'
                        }`}
                      >
                        {u.is_active ? 'ACTIVE' : 'DISABLED'}
                      </button>
                    )}
                  </td>
                  <td className="p-3 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        onClick={() => openEditModal(u)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        {lang === 'bn' ? 'এডিট' : 'Edit'}
                      </button>
                      {u.id !== currentUser?.id && (
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-900 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {lang === 'bn' ? 'মুছুন' : 'Delete'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Edit User / Change Password Modal */}
      {editingUser && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingUser(null);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-teal-700" />
                {lang === 'bn' ? 'অ্যাকাউন্ট এডিট / পাসওয়ার্ড পরিবর্তন' : 'Edit Account / Reset Password'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono">
              {t('username')}: <strong>{editingUser.username}</strong> ({editingUser.role})
            </div>

            <div>
              <label className="block text-sm font-bold mb-1">
                {lang === 'bn' ? 'সম্পূর্ণ নাম *' : 'Full Name *'}
              </label>
              <input
                type="text"
                required
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300"
              />
            </div>

            {editingUser.role === 'CASHIER' && (
              <div>
                <label className="block text-sm font-bold mb-1">{t('assignedProperty')} *</label>
                <select
                  required
                  value={editPropId}
                  onChange={(e) => setEditPropId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 font-semibold"
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-sm font-bold mb-1">
                {lang === 'bn'
                  ? 'নতুন পাসওয়ার্ড (পরিবর্তন না করলে খালি রাখুন)'
                  : 'New Password (leave blank to keep current)'}
              </label>
              <input
                type="text"
                minLength={4}
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder={editingUser.visible_password || 'Enter new password...'}
                className="w-full h-11 px-3 rounded-xl border-2 border-slate-300 font-mono"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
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
    </div>
  );
}
