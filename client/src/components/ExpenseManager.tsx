import React, { useState, useEffect } from 'react';
import { Wallet, Plus, ArrowRight } from 'lucide-react';
import confetti from 'canvas-confetti';
import { Expense, Settlement, TripMember, User } from '../types';
import { useBackHandler } from '../utils/backNavigation';

interface ExpenseManagerProps {
  expenses: Expense[];
  settlements: Settlement[];
  totalExpense: number;
  members: TripMember[];
  currentUser?: User | null;
  onAddExpense: (data: any) => Promise<void> | void;
  onSettle?: (s: Settlement) => Promise<void> | void;
}

export const ExpenseManager: React.FC<ExpenseManagerProps> = ({
  expenses,
  settlements,
  totalExpense,
  members,
  currentUser,
  onAddExpense,
  onSettle
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  useBackHandler(showAddModal, () => setShowAddModal(false), 85);
  const availablePayers =
    members.length > 0
      ? members.map((m) => ({ id: m.id, name: m.name }))
      : currentUser
        ? [{ id: currentUser.id, name: currentUser.name }]
        : [{ id: 'usr-alex', name: 'Alex Rover' }];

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
  }, [members.length, currentUser?.id]);

  const handleSettle = async (s: Settlement) => {
    await onSettle?.(s);
    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 }
    });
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
    <div className="p-4 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Wallet className="w-6 h-6 text-indigo-400" />
            <span>Trip Expense Manager & Debt Splitter</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Track group costs, category splits, and automated "Who Owes Whom" balance resolution.
          </p>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-indigo-600/30 flex items-center gap-1.5 transition-all"
        >
          <Plus className="w-4 h-4" /> Add Expense
        </button>
      </div>

      {/* Total & Per Member Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl">
          <span className="text-xs text-slate-400 font-medium">TOTAL TRIP EXPENSES</span>
          <p className="text-2xl font-black text-white mt-1">₹{totalExpense.toLocaleString()}</p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl">
          <span className="text-xs text-slate-400 font-medium">AVERAGE PER MEMBER</span>
          <p className="text-2xl font-black text-indigo-400 mt-1">
            ₹{Math.round(totalExpense / Math.max(1, availablePayers.length)).toLocaleString()}
          </p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl">
          <span className="text-xs text-slate-400 font-medium">ACTIVE SETTLEMENTS</span>
          <p className="text-2xl font-black text-emerald-400 mt-1">{settlements.length} Pending</p>
        </div>
      </div>

      {/* Grid: Settlements ("Who Owes Whom") & Recent Expenses List */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Settlements Graph */}
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <span>⚖️ Who Owes Whom</span>
          </h3>

          {settlements.length > 0 ? (
            <div className="space-y-3">
              {settlements.map((s, idx) => (
                <div key={idx} className="bg-slate-800/80 border border-slate-700/80 p-3.5 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-rose-400">{s.from}</span>
                    <ArrowRight className="w-4 h-4 text-slate-500" />
                    <span className="text-emerald-400">{s.to}</span>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-black text-white">₹{s.amount}</span>
                    <button
                      onClick={() => handleSettle(s)}
                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold shadow"
                    >
                      Settle Now
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-slate-500 text-xs">
              All group balances are settled! 🎉
            </div>
          )}
        </div>

        {/* Expenses List */}
        <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl space-y-4">
          <h3 className="text-base font-bold text-white flex items-center justify-between">
            <span>Recent Trip Expenses</span>
            <span className="text-xs text-slate-400 font-normal">{expenses.length} Records</span>
          </h3>

          {expenses.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs">
              No expenses added yet. Tap <strong>Add Expense</strong> to split costs with your group.
            </div>
          ) : (
            <div className="space-y-3">
              {expenses.map((exp) => (
                <div
                  key={exp.id}
                  className="bg-slate-800/80 border border-slate-700/80 p-4 rounded-xl flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center text-lg">
                      {categoryIcons[exp.category] || '💳'}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-white">{exp.description || exp.category.toUpperCase()}</h4>
                      <p className="text-xs text-slate-400">
                        Paid by <strong className="text-indigo-400">{exp.payer_name}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-base font-black text-white block">₹{exp.amount}</span>
                    <span className="text-[10px] text-slate-500 uppercase">{exp.category}</span>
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
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-lg font-bold text-white">Add Trip Expense</h3>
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
                    <option value="food">Food & Drinks</option>
                    <option value="fuel">Fuel / Petrol</option>
                    <option value="hotel">Hotel / Stay</option>
                    <option value="toll">Toll Charges</option>
                    <option value="parking">Parking</option>
                    <option value="tickets">Attraction Tickets</option>
                    <option value="other">Other</option>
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
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setShowAddModal(false)} className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold">
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!expenseForm.amount || parseFloat(expenseForm.amount) <= 0) return;
                  await onAddExpense(expenseForm);
                  setExpenseForm({ ...expenseForm, amount: '', description: '' });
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
    </div>
  );
};
