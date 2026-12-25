const express = require('express');
const db = require('../database/db');

const router = express.Router();

// Add Trip Expense
router.post('/add', (req, res) => {
  try {
    const { tripId, payerId, payerName, amount, category, description, participantIds, receiptData } = req.body;
    if (!tripId || !payerId || !amount) {
      return res.status(400).json({ error: 'tripId, payerId, and amount are required.' });
    }

    const expenseId = 'exp-' + Date.now();
    const numericAmount = parseFloat(amount);
    const cleanReceipt = typeof receiptData === 'string' && receiptData.startsWith('data:image/')
      ? receiptData.slice(0, 450000)
      : '';

    db.prepare(`
      INSERT INTO expenses (id, trip_id, payer_id, payer_name, amount, category, description, receipt_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(expenseId, tripId, payerId, payerName || 'Payer', numericAmount, category || 'food', description || '', cleanReceipt);

    // Split equally among participants (or all group members)
    let participants = participantIds && participantIds.length > 0 ? participantIds : [];
    if (participants.length === 0) {
      const members = db.prepare('SELECT user_id FROM trip_members WHERE trip_id = ?').all(tripId);
      participants = members.map(m => m.user_id);
    }

    const sharePerPerson = numericAmount / Math.max(1, participants.length);
    const shareStmt = db.prepare('INSERT INTO expense_shares (expense_id, user_id, share_amount) VALUES (?, ?, ?)');
    participants.forEach(uId => {
      shareStmt.run(expenseId, uId, sharePerPerson);
    });

    res.json({ success: true, expenseId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Trip Expenses & Net Balances ("Who owes whom")
router.get('/balances/:tripId', (req, res) => {
  try {
    const { tripId } = req.params;
    const expenses = db.prepare('SELECT * FROM expenses WHERE trip_id = ? ORDER BY created_at DESC').all(tripId);
    const shares = db.prepare(`
      SELECT es.user_id, u.name as user_name, SUM(es.share_amount) as total_owed
      FROM expense_shares es
      JOIN expenses e ON es.expense_id = e.id
      JOIN users u ON es.user_id = u.id
      WHERE e.trip_id = ?
      GROUP BY es.user_id
    `).all(tripId);

    const paid = db.prepare(`
      SELECT e.payer_id, u.name as payer_name, SUM(e.amount) as total_paid
      FROM expenses e
      JOIN users u ON e.payer_id = u.id
      WHERE e.trip_id = ?
      GROUP BY e.payer_id
    `).all(tripId);

    // Calculate net balances for each member
    const balancesMap = {};
    const members = db.prepare('SELECT tm.user_id, u.name, u.upi_id FROM trip_members tm JOIN users u ON tm.user_id = u.id WHERE tm.trip_id = ?').all(tripId);

    members.forEach(m => {
      balancesMap[m.user_id] = { userId: m.user_id, name: m.name, upiId: m.upi_id || '', paid: 0, owed: 0, net: 0 };
    });

    paid.forEach(p => {
      if (!balancesMap[p.payer_id]) balancesMap[p.payer_id] = { userId: p.payer_id, name: p.payer_name, paid: 0, owed: 0, net: 0 };
      balancesMap[p.payer_id].paid = p.total_paid;
    });

    shares.forEach(s => {
      if (!balancesMap[s.user_id]) balancesMap[s.user_id] = { userId: s.user_id, name: s.user_name, paid: 0, owed: 0, net: 0 };
      balancesMap[s.user_id].owed = s.total_owed;
    });

    const settledRows = db.prepare('SELECT * FROM settlements WHERE trip_id = ? ORDER BY settled_at DESC').all(tripId);
    settledRows.forEach(st => {
      if (!balancesMap[st.from_user_id]) {
        balancesMap[st.from_user_id] = { userId: st.from_user_id, name: st.from_name, paid: 0, owed: 0, net: 0 };
      }
      if (!balancesMap[st.to_user_id]) {
        balancesMap[st.to_user_id] = { userId: st.to_user_id, name: st.to_name, paid: 0, owed: 0, net: 0 };
      }
      balancesMap[st.from_user_id].paid += st.amount;
      balancesMap[st.to_user_id].paid -= st.amount;
    });

    Object.values(balancesMap).forEach(b => {
      b.net = Math.round((b.paid - b.owed) * 100) / 100;
    });

    // Settlement resolution algorithm (who pays whom)
    const debtors = Object.values(balancesMap).filter(b => b.net < -0.01).map(b => ({ ...b, net: Math.abs(b.net) }));
    const creditors = Object.values(balancesMap).filter(b => b.net > 0.01).map(b => ({ ...b }));
    const settlements = [];

    let i = 0, j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amount = Math.min(debtors[i].net, creditors[j].net);
      settlements.push({
        from: debtors[i].name,
        fromUserId: debtors[i].userId,
        to: creditors[j].name,
        toUserId: creditors[j].userId,
        toUpiId: creditors[j].upiId || '',
        amount: Math.round(amount * 100) / 100
      });

      debtors[i].net -= amount;
      creditors[j].net -= amount;

      if (debtors[i].net < 0.01) i++;
      if (creditors[j].net < 0.01) j++;
    }

    const totalExpense = expenses.reduce((sum, e) => sum + e.amount, 0);

    res.json({
      totalExpense,
      expenses,
      balances: Object.values(balancesMap),
      settlements,
      settlementHistory: settledRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Record a Settlement Payment
router.post('/settle', (req, res) => {
  try {
    const { tripId, fromUserId, fromName, toUserId, toName, amount } = req.body;
    if (!tripId || !fromUserId || !toUserId || !amount) {
      return res.status(400).json({ error: 'tripId, fromUserId, toUserId, and amount are required.' });
    }
    const id = 'stl-' + Date.now();
    db.prepare(`
      INSERT INTO settlements (id, trip_id, from_user_id, from_name, to_user_id, to_name, amount)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, tripId, fromUserId, fromName || 'Member', toUserId, toName || 'Member', parseFloat(amount));

    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
