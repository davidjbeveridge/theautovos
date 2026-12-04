import { addMsIso, cleanId } from './db.mjs';
import { createOrLinkOrder } from './shopmonkey.mjs';

const ORDER_API = 'https://api.shopmonkey.cloud/v3/order';
const CREATE_REQUESTED = 'create_requested';
const REVIEW_COLUMN = 'review_column:';

export function shopmonkeyLeadDestination(env) {
  const locationId = cleanId(env?.SHOPMONKEY_LEADS_LOCATION_ID);
  const workflowStatusId = cleanId(env?.SHOPMONKEY_LEADS_WORKFLOW_STATUS_ID);
  return locationId && workflowStatusId ? { locationId, workflowStatusId } : null;
}

export async function claimShopmonkeyLead(db, job, now) {
  // A claimed job stays pending until its lease expires and cannot be retried from the admin UI.
  return db.prepare(
    `UPDATE outbound_jobs SET status='pending', next_attempt_at=?, updated_at=?
     WHERE id=? AND status IN ('pending','retry') AND next_attempt_at<=? RETURNING *`
  ).bind(addMsIso(now, 120_000), now, job.id, now).first();
}

async function writeLeadReceipt(db, job, receipt) {
  await db.prepare('UPDATE outbound_jobs SET provider_receipt=? WHERE id=?').bind(receipt, job.id).run();
}

async function resolveOrder(db, job, orderBody, send) {
  if (job.provider_receipt.startsWith(REVIEW_COLUMN)) {
    const orderId = cleanId(job.provider_receipt.slice(REVIEW_COLUMN.length));
    const response = await send(`${ORDER_API}/${encodeURIComponent(orderId)}`);
    const body = response.ok ? await response.json() : null;
    if (body?.success !== true || body.data?.id !== orderId) {
      return { status: 'retry', error: 'Shopmonkey order lookup is unavailable.' };
    }
    return confirmedOrder(body.data, orderBody);
  }
  if (job.provider_receipt && job.provider_receipt !== CREATE_REQUESTED) {
    const orderId = cleanId(job.provider_receipt);
    return orderId ? { orderId } : { status: 'failed', error: 'The saved Shopmonkey order reference is invalid.' };
  }

  if (job.provider_receipt === CREATE_REQUESTED) {
    // Shopmonkey does not document an idempotency key for order creation. An uncertain response
    // must be reconciled by reference before another create can be attempted by an operator.
    const url = new URL(ORDER_API);
    url.searchParams.set('where', JSON.stringify({ name: orderBody.name, locationId: orderBody.locationId }));
    url.searchParams.set('limit', '2');
    const response = await send(url);
    const body = response.ok ? await response.json() : null;
    if (body?.success !== true || !Array.isArray(body.data)) {
      return { status: 'retry', error: 'Shopmonkey order lookup is unavailable.' };
    }
    const matches = body.data.filter(order => order.name === orderBody.name && order.locationId === orderBody.locationId);
    if (matches.length !== 1 || body.meta?.hasMore || !cleanId(matches[0]?.id)) {
      return { status: 'retry', error: 'Shopmonkey order creation is unconfirmed. Check the inquiry reference in Shopmonkey.' };
    }
    return confirmedOrder(matches[0], orderBody);
  }

  await writeLeadReceipt(db, job, CREATE_REQUESTED);
  const response = await send(ORDER_API, { method: 'POST', body: JSON.stringify(orderBody) });
  if (response.status === 429 || [400, 401, 403, 404, 422].includes(response.status)) {
    await writeLeadReceipt(db, job, '');
    return { status: response.status === 429 ? 'retry' : 'failed', error: `Shopmonkey declined the estimate (HTTP ${response.status}).` };
  }
  if (!response.ok) return { status: 'retry', error: 'Shopmonkey order creation is unconfirmed.' };
  const body = await response.json();
  return confirmedOrder(body.success === true ? body.data : null, orderBody);
}

function confirmedOrder(order, orderBody) {
  const orderId = cleanId(order?.id);
  if (!orderId || order.locationId !== orderBody.locationId) {
    return { status: 'retry', error: 'Shopmonkey did not confirm the order and location.' };
  }
  if (order.workflowStatusId !== orderBody.workflowStatusId) {
    return { orderId, error: 'Shopmonkey created the estimate in a different column. Review its workflow status.' };
  }
  return { orderId };
}

export async function dispatchShopmonkeyLead(db, env, job, queuedDestination, fetcher, now) {
  const destination = shopmonkeyLeadDestination(env);
  const token = env.SHOPMONKEY_LEAD_API_TOKEN?.trim();
  if (!destination || !token) return { status: 'failed', error: 'Shopmonkey lead destination or key is unavailable.' };
  if (destination.locationId !== queuedDestination.locationId ||
      destination.workflowStatusId !== queuedDestination.workflowStatusId) {
    return { status: 'failed', error: 'The Shopmonkey lead destination has changed. Review the original inquiry.' };
  }

  const inquiry = await db.prepare('SELECT * FROM inquiries WHERE id=?').bind(job.entity_id).first();
  if (!inquiry) return { status: 'failed', error: 'The original website inquiry is unavailable.' };
  const orderBody = {
    ...destination,
    name: `Website inquiry ${inquiry.id}`,
    attributionSource: 'WorkRequestForm',
    complaint: [
      `Website inquiry from ${inquiry.name}`,
      inquiry.email && `Email: ${inquiry.email}`,
      inquiry.phone && `Phone: ${inquiry.phone}`,
      `Preferred reply: ${inquiry.reply}`,
      `Service: ${inquiry.service}`,
      `Vehicle: ${inquiry.vehicle}`,
      inquiry.timing && `Timing: ${inquiry.timing}`,
      inquiry.message
    ].filter(Boolean).join('\n')
  };
  const send = (url, options) => fetcher(url, {
    ...options,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000)
  });

  let result;
  try {
    result = await resolveOrder(db, job, orderBody, send);
  } catch {
    return { status: 'retry', error: 'Shopmonkey lead delivery could not be confirmed.' };
  }
  if (!result.orderId) return result;
  await writeLeadReceipt(db, job, result.error ? REVIEW_COLUMN + result.orderId : result.orderId);
  const link = await createOrLinkOrder(db, {
    externalSource: 'shopmonkey',
    externalOrderId: result.orderId,
    inquiryId: inquiry.id,
    service: inquiry.service,
    actorEmail: 'shopmonkey_lead',
    now
  });
  if (!link.ok || link.order.inquiry_id !== inquiry.id) {
    return { status: 'failed', error: 'Review the Shopmonkey estimate’s existing inquiry link.' };
  }
  if (result.error) return { status: 'failed', error: result.error };
  return { status: 'succeeded', receipt: result.orderId };
}
