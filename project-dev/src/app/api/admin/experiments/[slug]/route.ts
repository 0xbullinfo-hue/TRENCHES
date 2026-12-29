import { NextResponse } from 'next/server';
import { getAuthSession } from '@/server/auth';
import { isAdminWallet } from '@/lib/config';
import {
  executeAdminExperimentMutation,
  getAdminExperimentsOverview,
  type AdminExperimentAction,
} from '@/server/experiments-admin';
import type { ExperimentEpisode } from '@/lib/experiments/comics';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

const VALID_ACTIONS = new Set<AdminExperimentAction>([
  'link_call',
  'save_draft',
  'submit_review',
  'approve',
  'revoke_approval',
]);

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const session = await getAuthSession(req);
  if (!session || !isAdminWallet(session.wallet)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  const { slug } = await context.params;
  const normalized = slug.trim().toLowerCase();
  const overview = await getAdminExperimentsOverview();
  const experiment = overview.experiments.find((e) => e.slug === normalized) ?? null;
  if (!experiment) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json(
    {
      ok: true,
      experiment,
      availableCalls: overview.availableCalls,
      registryAvailable: overview.registryAvailable,
      storeAvailable: overview.storeAvailable,
    },
    { status: 200, headers: NO_STORE }
  );
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const session = await getAuthSession(req);
  if (!session || !isAdminWallet(session.wallet)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'bad_request', message: 'Invalid JSON body' },
      { status: 400, headers: NO_STORE }
    );
  }

  const action = typeof body.action === 'string' ? (body.action.trim() as AdminExperimentAction) : null;
  if (!action || !VALID_ACTIONS.has(action)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'validation_error',
        message: 'action must be one of link_call, save_draft, submit_review, approve, revoke_approval',
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const { slug } = await context.params;
  const result = await executeAdminExperimentMutation({
    slug,
    action,
    linkedCallId:
      body.linkedCallId === undefined
        ? undefined
        : body.linkedCallId === null
          ? null
          : String(body.linkedCallId),
    episode: (body.episode as ExperimentEpisode | null | undefined) ?? undefined,
    adminWallet: session.wallet,
  });

  return NextResponse.json(result.body, {
    status: result.httpStatus,
    headers: NO_STORE,
  });
}
