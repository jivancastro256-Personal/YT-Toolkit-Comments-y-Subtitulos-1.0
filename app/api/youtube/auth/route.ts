import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import {
  createInnertube,
  ClientType,
  loadStoredOAuthTokens,
  saveStoredOAuthTokens,
  clearStoredOAuthTokens,
  savePendingDeviceFlow,
  loadPendingDeviceFlow,
  deletePendingDeviceFlow,
  type StoredOAuthTokens,
} from '@/lib/youtubei';

export async function GET() {
  const tokens = await loadStoredOAuthTokens();
  return NextResponse.json({
    authenticated: Boolean(tokens),
    expiresAt: tokens?.expiry_date || null,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || '');

    if (action === 'start') {
      const yt = await createInnertube({
        client_type: ClientType.TV,
        retrieve_player: false,
        generate_session_locally: true,
      });

      const clientId = await yt.session.oauth.getClientID();
      yt.session.oauth.client_id = clientId;
      const deviceData = await yt.session.oauth.getDeviceAndUserCode();

      const flowId = crypto.randomUUID();
      await savePendingDeviceFlow(flowId, {
        device_code: deviceData.device_code,
        client_id: clientId.client_id,
        client_secret: clientId.client_secret,
        expires_at: Date.now() + (deviceData.expires_in || 1800) * 1000,
      });

      return NextResponse.json({
        flowId,
        user_code: deviceData.user_code,
        verification_url: deviceData.verification_url || 'https://www.google.com/device',
        expires_in: deviceData.expires_in || 1800,
        interval: deviceData.interval || 5,
      });
    }

    if (action === 'poll') {
      const flowId = String(body?.flowId || '').trim();
      if (!flowId) {
        return NextResponse.json({ status: 'error', error: 'flowId requerido.' }, { status: 400 });
      }

      const pending = await loadPendingDeviceFlow(flowId);
      if (!pending) {
        return NextResponse.json(
          { status: 'error', error: 'El código de vinculación expiró o no existe. Genera uno nuevo.' },
          { status: 404 }
        );
      }

      const tokenRes = await fetch('https://www.youtube.com/o/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: pending.client_id,
          client_secret: pending.client_secret,
          code: pending.device_code,
          grant_type: 'http://oauth.net/grant_type/device/1.0',
        }),
        signal: AbortSignal.timeout(10000),
      });

      const tokenData = await tokenRes.json();

      if (tokenData?.error) {
        if (tokenData.error === 'authorization_pending' || tokenData.error === 'slow_down') {
          return NextResponse.json({ status: 'pending' });
        }
        await deletePendingDeviceFlow(flowId);
        const message =
          tokenData.error === 'access_denied'
            ? 'Autorización denegada por el usuario.'
            : tokenData.error === 'expired_token'
              ? 'El código expiró antes de confirmarse. Genera uno nuevo.'
              : `Error de autorización: ${tokenData.error}`;
        return NextResponse.json({ status: 'error', error: message });
      }

      if (tokenData?.access_token && tokenData?.refresh_token) {
        const stored: StoredOAuthTokens = {
          access_token: String(tokenData.access_token),
          refresh_token: String(tokenData.refresh_token),
          expiry_date: new Date(
            Date.now() + Number(tokenData.expires_in || 3600) * 1000
          ).toISOString(),
          scope: tokenData.scope ? String(tokenData.scope) : undefined,
          token_type: tokenData.token_type ? String(tokenData.token_type) : 'Bearer',
          client: {
            client_id: pending.client_id,
            client_secret: pending.client_secret,
          },
        };

        await saveStoredOAuthTokens(stored);
        await deletePendingDeviceFlow(flowId);

        return NextResponse.json({
          status: 'authenticated',
          expiresAt: stored.expiry_date,
        });
      }

      return NextResponse.json({ status: 'pending' });
    }

    if (action === 'logout') {
      const existing = await loadStoredOAuthTokens();
      if (existing?.access_token) {
        await fetch(
          `https://www.youtube.com/o/oauth2/revoke?token=${encodeURIComponent(existing.access_token)}`,
          { method: 'POST', signal: AbortSignal.timeout(5000) }
        ).catch(() => {});
      }
      await clearStoredOAuthTokens();
      return NextResponse.json({ authenticated: false });
    }

    return NextResponse.json({ error: 'Acción no soportada.' }, { status: 400 });
  } catch (err: unknown) {
    const errorObj = err as Error;
    return NextResponse.json(
      { error: errorObj?.message || 'Error en la autenticación de YouTube.' },
      { status: 500 }
    );
  }
}
