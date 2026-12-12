import { MongoClient, ObjectId } from 'mongodb';
import { fileURLToPath } from 'node:url';

/** One-time, idempotent operator action. Never creates a Stripe customer or payment. */
export async function grantComplimentaryPro(db, emails, { apply = false, supportOperator = false } = {}) {
  if (![1, 2].includes(emails.length) || (supportOperator && emails.length !== 1) || new Set(emails).size !== emails.length || emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new Error('Podaj jeden adres operatora lub maksymalnie dwa różne adresy dla Pro.');
  }
  const users = await db.collection('User').find({ email: { $in: emails } }, { projection: { _id: 1, email: 1, emailVerifiedAt: 1 } }).toArray();
  if (users.length !== emails.length || users.some(user => !emails.includes(user.email))) throw new Error('Nie znaleziono wszystkich kont. Nie zmieniono żadnego planu.');
  if (emails.length === 1 && !(users[0].emailVerifiedAt instanceof Date)) {
    throw new Error('Najpierw potwierdź adres e-mail konta.');
  }
  const subscriptions = await db.collection('Subscription').find({ userId: { $in: users.map(user => user._id) } }).toArray();
  if (subscriptions.some(sub => sub.stripeCustomerId || sub.stripeSubscriptionId || sub.stripePriceId)) {
    throw new Error('Jedno z kont jest połączone ze Stripe. Nie zmieniono żadnego planu; rozliczenie wymaga osobnej decyzji.');
  }
  if (subscriptions.some(sub => sub.status === 'active' && sub.accessSource !== 'complimentary')) {
    throw new Error('Jedno z kont ma już aktywny plan z innego źródła. Nie zmieniono żadnego planu.');
  }
  const isComplimentary = sub => sub?.accessSource === 'complimentary' && sub.status === 'active' &&
    ['yearly', 'monthly'].includes(sub.plan) && !sub.currentPeriodEnd && !sub.cancelAtPeriodEnd;
  const result = users.map(user => {
    const sub = subscriptions.find(s => String(s.userId) === String(user._id));
    return { email: user.email, supportOperator, status: isComplimentary(sub) ? 'już przyznany' : 'do przyznania' };
  });
  if (!apply) return result;

  const session = db.client.startSession();
  try {
    await session.withTransaction(async () => {
      // Repeat checks inside the transaction so a concurrent payment cannot be overwritten.
      const current = await db.collection('Subscription').find({ userId: { $in: users.map(user => user._id) } }, { session }).toArray();
      if (current.some(sub => sub.stripeCustomerId || sub.stripeSubscriptionId || sub.stripePriceId || (sub.status === 'active' && sub.accessSource !== 'complimentary'))) {
        throw new Error('Plan zmienił się w trakcie operacji. Niczego nie nadpisano.');
      }
      const now = new Date();
      for (const user of users) {
        if (emails.length === 1) {
          // Write fence binds the grant to the verified account even during an email change.
          const check = await db.collection('User').updateOne(
            { _id: user._id, email: user.email, emailVerifiedAt: user.emailVerifiedAt },
            { $set: { updatedAt: now } }, { session });
          if (check.matchedCount !== 1) throw new Error('Konto zmieniło się. Przerwano operację.');
          if (supportOperator) {
            await db.collection('_supportOperators').updateOne(
              { _id: user._id, email: user.email },
              { $setOnInsert: { grantedAt: now, source: 'operator-script' } }, { upsert: true, session });
          }
        }
        const existing = current.find(sub => String(sub.userId) === String(user._id));
        if (isComplimentary(existing)) continue;
        if (existing) {
          await db.collection('Subscription').updateOne({ _id: existing._id, userId: user._id }, { $set: {
            plan: 'yearly', status: 'active', currentPeriodEnd: null, cancelAtPeriodEnd: false,
            accessSource: 'complimentary', updatedAt: now,
          } }, { session });
        } else {
          await db.collection('Subscription').insertOne({
            _id: new ObjectId(), userId: user._id, plan: 'yearly', status: 'active',
            currentPeriodEnd: null, cancelAtPeriodEnd: false, accessSource: 'complimentary',
            stripeCustomerId: null, stripeSubscriptionId: null, stripePriceId: null,
            createdAt: now, updatedAt: now,
          }, { session });
        }
        await db.collection('_complimentaryProGrants').insertOne({ userId: user._id, email: user.email, grantedAt: now, source: 'operator-script' }, { session });
      }
    });
  } finally { await session.endSession(); }
  return result.map(item => ({ ...item, status: 'aktywny' }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const supportOperator = args.includes('--support-operator');
  if (args.some(arg => arg.startsWith('--') && !['--apply','--support-operator'].includes(arg) && !arg.startsWith('--database='))) throw new Error('Nieznana opcja.');
  const expectedDb = args.find(arg => arg.startsWith('--database='))?.slice('--database='.length);
  const emails = args.filter(arg => !arg.startsWith('--')).map(email => email.trim().toLowerCase());
  if (!process.env.DATABASE_URL?.startsWith('mongodb')) throw new Error('Brak DATABASE_URL w środowisku operatora.');
  const client = new MongoClient(process.env.DATABASE_URL);
  try {
    await client.connect();
    const db = client.db();
    if (!expectedDb || db.databaseName !== expectedDb || ['admin', 'local', 'config'].includes(expectedDb)) {
      throw new Error('Podaj --database=NAZWA zgodną z bazą w DATABASE_URL.');
    }
    const result = await grantComplimentaryPro(db, emails, { apply, supportOperator });
    console.log(JSON.stringify({ applied: apply, accounts: result }));
  } finally { await client.close(); }
}
