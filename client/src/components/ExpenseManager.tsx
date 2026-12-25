import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  Image as ImageIcon,
  Plus,
  Receipt,
  Smartphone,
  Trash2,
  UserPlus,
  Wallet,
  Wrench,
  X
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Expense, LiveFriend, Settlement, TripMember, User } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import {
  buildUpiPaymentUri,
  compressReceiptImage,
  getUpiBook,
  saveUpiEntry
} from '../utils/garageStore';
import { launchExternalUpiUri } from '../utils/gps';

interface ExpenseManagerProps {
  expenses: Expense[];
  settlements: Settlement[];
  totalExpense: number;
  members: TripMember[];
  friends?: LiveFriend[];
  hasActiveTrip?: boolean;
  currentUser?: User | null;
  garageAlertCount?: number;
  onOpenGarage?: () => void;
  onSaveMyUpiId?: (upiId: string) => Promise<void> | void;
  onAddExpense: (data: any) => Promise<void> | void;
  onSettle?: (s: Settlement) => Promise<void> | void;
}

export const ExpenseManager: React.FC<ExpenseManagerProps> = ({
  expenses,
  settlements,
  totalExpense,
  members,
  friends = [],
  hasActiveTrip = false,
  currentUser,
  garageAlertCount = 0,
  onOpenGarage,
  onSaveMyUpiId,
  onAddExpense,
  onSettle
}) => {
  const userId = currentUser?.id || 'guest';
  const [showAddModal, setShowAddModal] = useState(false);
  const [showUpiEdit, setShowUpiEdit] = useState(false);
  const [myUpiDraft, setMyUpiDraft] = useState(currentUser?.upi_id || '');
  const [upiBook, setUpiBook] = useState<Record<string, string>>(() => getUpiBook(userId));
  const [promptPayFor, setPromptPayFor] = useState<Settlement | null>(null);
  const [receiverUpiDraft, setReceiverUpiDraft] = useState('');
  const [viewingReceiptUrl, setViewingReceiptUrl] = useState<string | null>(null);
  const [customSplitNames, setCustomSplitNames] = useState<{ id: string; name: string }[]>([]);
  const [newRoommateName, setNewRoommateName] = useState('');
  const [receiptData, setReceiptData] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(Boolean(viewingReceiptUrl), () => setViewingReceiptUrl(null), 95);
  useBackHandler(Boolean(promptPayFor), () => setPromptPayFor(null), 90);
  useBackHandler(showUpiEdit, () => setShowUpiEdit(false), 88);
  useBackHandler(showAddModal && !viewingReceiptUrl, () => setShowAddModal(false), 85);

  useEffect(() => {
    setMyUpiDraft(currentUser?.upi_id || '');
    setUpiBook(getUpiBook(userId));
  }, [userId, currentUser?.upi_id]);

  // Combine group members, OR (for solo/roommate daily expense mode) self + accepted friends + custom roommates
  const availablePayers: { id: string; name: string; upi_id?: string }[] =
    hasActiveTrip && members.length > 0
      ? members.map((m) => ({ id: m.id, name: m.name, upi_id: m.upi_id }))
      : [
          {
            id: currentUser?.id || 'usr-self',
            name: currentUser?.name || 'You',
            upi_id: currentUser?.upi_id
          },
          ...friends.map((f) => ({ id: f.friendId, name: f.name })),
          ...customSplitNames
        ];

  const [expenseForm, setExpenseForm] = useState({
    amount: '',
    category: 'food',
    description: '',
    payerId: availablePayers[0].id,
    payerName: availablePayers[0].name
  });

  useEffect(() => {
    if (!availablePayers.some((p) => p.id === expenseForm.payerId)) {
      setExpenseForm((prev) => ({
        ...prev,
        payerId: availablePayers[0].id,
        payerName: availablePayers[0].name
      }));
    }
  }, [members.length, friends.length, hasActiveTrip, currentUser?.id]);

  const handleSettle = async (s: Settlement) => {
    await onSettle?.(s);
    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 }
    });
  };

  const resolveUpiForPeer = (s: Settlement): string => {
    if (s.toUpiId && s.toUpiId.includes('@')) return s.toUpiId.trim();
    const memberHit = members.find((m) => m.id === s.toUserId)?.upi_id;
    if (memberHit && memberHit.includes('@')) return memberHit.trim();
    if (s.toUserId === currentUser?.id && currentUser?.upi_id?.includes('@')) {
      return currentUser.upi_id.trim();
    }
    return (upiBook[s.toUserId] || '').trim();
  };

  const handlePayViaUpi = async (s: Settlement) => {
    const upi = resolveUpiForPeer(s);
    if (!upi) {
      setReceiverUpiDraft('');
      setPromptPayFor(s);
      return;
    }
    const uri = buildUpiPaymentUri({
      upiId: upi,
      payeeName: s.to,
      amount: s.amount,
      note: `TripSync Settle with ${s.to}`
    });
    const launched = await launchExternalUpiUri(uri, `Pay ₹${s.amount} to ${s.to}`);
    if (!launched) {
      alert(`UPI Deep Link ready for ${upi} (₹${s.amount}). Install Google Pay, PhonePe, or Paytm to launch directly.`);
    }
  };

  const handleConfirmReceiverUpiAndPay = async () => {
    if (!promptPayFor) return;
    const clean = receiverUpiDraft.trim();
    if (!clean.includes('@')) {
      alert('Enter a valid UPI ID (e.g., name@okaxis or 9876543210@ybl).');
      return;
    }
    const updated = saveUpiEntry(userId, promptPayFor.toUserId, clean);
    setUpiBook(updated);
    const target = { ...promptPayFor, toUpiId: clean };
    setPromptPayFor(null);
    await handlePayViaUpi(target);
  };

  const handlePickReceipt = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapacitorCamera.getPhoto({
          quality: 75,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Prompt
        });
        if (photo?.dataUrl) {
          const compressed = await compressReceiptImage(photo.dataUrl);
          setReceiptData(compressed);
          return;
        }
      } catch {}
    }
    fileInputRef.current?.click();
  };

  const handleReceiptFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const compressed = await compressReceiptImage(reader.result);
        setReceiptData(compressed);
      }
    };
    reader.readAsDataURL(file);
  };

  const categoryIcons: Record<string, string> = {
    food: '🍔',
    hotel: '🏨',
    fuel: '⛽',
    toll: '🛣️',
    parking: '🅿️',
    tickets: '🎟️',
    other: '💳'
  };

  return (
    <div className="p-4 pb-24 max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Wallet className="w-6 h-6 text-indigo-400" />
            <span>{hasActiveTrip ? 'Trip Expense & UPI Splitter' : 'Daily Expense, Roommate Split & Garage'}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {hasActiveTrip
              ? 'Group cost splits, bill receipts, and 1-tap UPI settlement.'
              : 'Works solo or with roommates — log bills, upload receipts & settle via GPay / PhonePe.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenGarage && (
            <button
              type="button"
              onClick={onOpenGarage}
              className="px-3.5 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 font-bold text-xs flex items-center gap-1.5 relative transition-all active:scale-95"
            >
              <Wrench className="w-4 h-4" />
              <span>Garage &amp; Fuel</span>
              {garageAlertCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black leading-none flex items-center gap-0.5">
                  <AlertTriangle className="w-2.5 h-2.5" />
                  {garageAlertCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowUpiEdit((v) => !v)}
            className="px-3.5 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-emerald-500/40 text-emerald-300 font-bold text-xs flex items-center gap-1.5 transition-all active:scale-95"
          >
            <Smartphone className="w-4 h-4" />
            <span>{currentUser?.upi_id ? currentUser.upi_id : 'Set My UPI'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-full shadow-lg shadow-indigo-600/30 flex items-center gap-1.5 transition-all active:scale-95"
          >
            <Plus className="w-4 h-4" /> Add Expense
          </button>
        </div>
      </div>

      {/* Inline My UPI ID Editor */}
      {showUpiEdit && (
        <div className="bg-slate-900/95 border border-emerald-500/40 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shadow-xl">
          <div className="flex-1">
            <label className="text-[11px] font-bold text-emerald-300 block mb-1">
              Your UPI ID (shared automatically with group members so they can Pay You in 1 tap)
            </label>
            <input
              type="text"
              value={myUpiDraft}
              onChange={(e) => setMyUpiDraft(e.target.value)}
              placeholder="e.g., yourname@okaxis or 9876543210@ybl"
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="flex items-center gap-2 sm:pt-4">
            <button
              type="button"
              onClick={async () => {
                await onSaveMyUpiId?.(myUpiDraft.trim());
                setShowUpiEdit(false);
              }}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5" /> Save UPI
            </button>
            <button
              type="button"
              onClick={() => setShowUpiEdit(false)}
              className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Total & Per Member Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl">
          <span className="text-xs text-slate-400 font-medium">TOTAL EXPENSES</span>
          <p className="text-2xl font-black text-white mt-1">₹{totalExpense.toLocaleString()}</p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl">
          <span className="text-xs text-slate-400 font-medium">AVERAGE PER PERSON</span>
          <p className="text-2xl font-black text-indigo-400 mt-1">
            ₹{Math.round(totalExpense / Math.max(1, availablePayers.length)).toLocaleString()}
          </p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl">
          <span className="text-xs text-slate-400 font-medium">ACTIVE SETTLEMENTS</span>
          <p className="text-2xl font-black text-emerald-400 mt-1">{settlements.length} Pending</p>
        </div>
      </div>

      {/* Grid: Settlements ("Who Owes Whom" + Pay via UPI) & Recent Expenses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <span>⚖️ Who Owes Whom</span>
          </h3>

          {settlements.length > 0 ? (
            <div className="space-y-3">
              {settlements.map((s, idx) => {
                const knownUpi = resolveUpiForPeer(s);
                return (
                  <div key={idx} className="bg-slate-800/80 border border-slate-700/80 p-3.5 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-rose-400 truncate max-w-[110px]">{s.from}</span>
                      <ArrowRight className="w-4 h-4 text-slate-500 shrink-0" />
                      <span className="text-emerald-400 truncate max-w-[110px]">{s.to}</span>
                    </div>

                    {knownUpi && (
                      <p className="text-[10.5px] text-cyan-300 truncate">UPI: {knownUpi}</p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-sm font-black text-white">₹{s.amount}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handlePayViaUpi(s)}
                          className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-extrabold shadow flex items-center gap-1 active:scale-95"
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>Pay UPI</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSettle(s)}
                          className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold shadow active:scale-95"
                        >
                          Settle
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-center py-8 text-slate-500 text-xs">
              All balances are settled! 🎉
            </div>
          )}
        </div>

        {/* Expenses List + Receipt Thumbnails */}
        <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl space-y-4">
          <h3 className="text-base font-bold text-white flex items-center justify-between">
            <span>Recent Expenses &amp; Receipts</span>
            <span className="text-xs text-slate-400 font-normal">{expenses.length} Records</span>
          </h3>

          {expenses.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs">
              No expenses added yet. Tap <strong>Add Expense</strong> to log daily or group costs.
            </div>
          ) : (
            <div className="space-y-3">
              {expenses.map((exp) => (
                <div
                  key={exp.id}
                  className="bg-slate-800/80 border border-slate-700/80 p-4 rounded-xl flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center text-lg shrink-0">
                      {categoryIcons[exp.category] || '💳'}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-white truncate">
                        {exp.description || exp.category.toUpperCase()}
                      </h4>
                      <p className="text-xs text-slate-400 truncate">
                        Paid by <strong className="text-indigo-400">{exp.payer_name}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {exp.receipt_data && (
                      <button
                        type="button"
                        onClick={() => setViewingReceiptUrl(exp.receipt_data!)}
                        className="px-2.5 py-1.5 rounded-full bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-[10.5px] font-bold flex items-center gap-1"
                        title="View Bill Receipt"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>Bill</span>
                      </button>
                    )}
                    <div className="text-right">
                      <span className="text-base font-black text-white block">₹{exp.amount}</span>
                      <span className="text-[10px] text-slate-500 uppercase">{exp.category}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Add Expense Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 w-full max-w-md space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Add Expense</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Amount (₹)</label>
                <input
                  type="number"
                  placeholder="e.g. 2400"
                  value={expenseForm.amount}
                  onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Category</label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                  >
                    <option value="food">Food &amp; Drinks</option>
                    <option value="fuel">Fuel / Petrol</option>
                    <option value="hotel">Hotel / Stay</option>
                    <option value="toll">Toll Charges</option>
                    <option value="parking">Parking</option>
                    <option value="tickets">Attraction Tickets</option>
                    <option value="other">Other / Room Rent</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Paid By</label>
                  <select
                    value={expenseForm.payerId}
                    onChange={(e) => {
                      const sel = availablePayers.find((m) => m.id === e.target.value);
                      setExpenseForm({ ...expenseForm, payerId: e.target.value, payerName: sel?.name || 'You' });
                    }}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                  >
                    {availablePayers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!hasActiveTrip && (
                <div className="bg-slate-800/60 border border-slate-700/70 rounded-xl p-2.5 space-y-2">
                  <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
                    <UserPlus className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Add Roommate / Person to Split With ({availablePayers.length} in split)</span>
                  </span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newRoommateName}
                      onChange={(e) => setNewRoommateName(e.target.value)}
                      placeholder="Roommate name (e.g. Karthik)"
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = newRoommateName.trim();
                        if (!clean) return;
                        const id = `rm-${clean.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now()}`;
                        setCustomSplitNames((prev) => [...prev, { id, name: clean }]);
                        setNewRoommateName('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs text-slate-400 block mb-1">Description / Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Lunch at Sangeetha Restaurant"
                  value={expenseForm.description}
                  onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                />
              </div>

              {/* Optional Receipt / Bill Upload */}
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleReceiptFileChange}
                  className="hidden"
                />
                {receiptData ? (
                  <div className="relative rounded-xl overflow-hidden border border-slate-700 bg-slate-950">
                    <img src={receiptData} alt="Bill receipt" className="w-full h-28 object-cover" />
                    <button
                      type="button"
                      onClick={() => setReceiptData('')}
                      className="absolute top-2 right-2 w-8 h-8 rounded-full bg-slate-950/85 text-rose-300 border border-slate-700 flex items-center justify-center"
                      aria-label="Remove receipt photo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handlePickReceipt}
                    className="w-full py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-750 border border-dashed border-slate-600 text-xs font-bold text-slate-200 flex items-center justify-center gap-2"
                  >
                    <Camera className="w-4 h-4 text-cyan-400" />
                    <ImageIcon className="w-4 h-4 text-indigo-400" />
                    <span>Upload Bill / Receipt Photo (Optional)</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!expenseForm.amount || parseFloat(expenseForm.amount) <= 0) return;
                  await onAddExpense({
                    ...expenseForm,
                    receiptData: receiptData || undefined,
                    participants: availablePayers
                  });
                  setExpenseForm({ ...expenseForm, amount: '', description: '' });
                  setReceiptData('');
                  setShowAddModal(false);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg"
              >
                Save Expense
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receiver UPI Prompt Modal when receiver hasn't saved a UPI ID yet */}
      {promptPayFor && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-indigo-500/40 rounded-2xl p-5 w-full max-w-sm space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-white">Pay {promptPayFor.to} (₹{promptPayFor.amount})</h4>
              <button
                type="button"
                onClick={() => setPromptPayFor(null)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Enter {promptPayFor.to}&apos;s UPI ID once to launch GPay / PhonePe / Paytm:
            </p>
            <input
              type="text"
              value={receiverUpiDraft}
              onChange={(e) => setReceiverUpiDraft(e.target.value)}
              placeholder="e.g., friend@okicici or 9876543210@ybl"
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-indigo-400"
            />
            <button
              type="button"
              onClick={handleConfirmReceiverUpiAndPay}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <Smartphone className="w-4 h-4" />
              <span>Save &amp; Pay via UPI</span>
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Bill Receipt Lightbox */}
      {viewingReceiptUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4"
          onClick={() => setViewingReceiptUrl(null)}
        >
          <button
            type="button"
            onClick={() => setViewingReceiptUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-slate-800 text-white border border-slate-600 flex items-center justify-center"
            aria-label="Close receipt"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={viewingReceiptUrl}
            alt="Expense receipt"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
