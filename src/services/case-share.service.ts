// Layer 2 (Domain/Services): Secure Consultant Case Sharing Service (<250 lines)
import crypto from 'crypto';
import { db, sqlite, IS_SQLITE } from '@/db';
import { caseShares, studies, patients, reports, users } from '@/db/schema';
import { eq, desc, and } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '@/services/auth-crypto';
import { logAudit } from '@/services/audit.service';
import { getStudyManifest } from '@/services/study-manifest.service';
import { config } from '@/lib/config';

const SHARE_SECRET = process.env.SHARE_SIGNING_SECRET || config.apiSecretKey || 'rad_suite_secure_consultant_share_2026';

export interface CreateShareInput {
  studyId: string;
  password?: string;
  passwordHint?: string;
  durationHours?: number;
  expiresAt?: string;
  maxViews?: number;
}

export interface ShareResult {
  id: string;
  studyId: string;
  token: string;
  passwordPin: string;
  passwordHint?: string;
  expiresAt: string;
  durationHours: number;
  shareUrl: string;
}

export function generateMemorablePin(): string {
  const num = crypto.randomInt(100, 999);
  return `RAD-${num}`;
}

export function generateShareToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function createShareSessionProof(token: string, shareId: string, expiresAt: string): string {
  const payload = `${token}:${shareId}:${expiresAt}`;
  const hmac = crypto.createHmac('sha256', SHARE_SECRET).update(payload).digest('hex');
  return Buffer.from(JSON.stringify({ payload, hmac })).toString('base64url');
}

export function verifyShareSessionProof(token: string, proof?: string): boolean {
  if (!proof) return false;
  try {
    const raw = Buffer.from(proof, 'base64url').toString('utf8');
    const { payload, hmac } = JSON.parse(raw);
    const expected = crypto.createHmac('sha256', SHARE_SECRET).update(payload).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expected))) {
      return false;
    }
    const [payloadToken, , expiresAtStr] = payload.split(':');
    if (payloadToken !== token) return false;
    if (new Date(expiresAtStr).getTime() <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

export async function createCaseShare(userId: string, input: CreateShareInput): Promise<ShareResult> {
  const [study] = await db.select().from(studies).where(eq(studies.id, input.studyId as any)).limit(1);
  if (!study) {
    throw new Error('Study not found');
  }

  const token = generateShareToken();
  const passwordPin = (input.password || '').trim() || generateMemorablePin();
  const passwordHash = await hashPassword(passwordPin);

  const durationHours = input.durationHours && input.durationHours > 0 ? input.durationHours : 72;
  const expiresAt = input.expiresAt
    ? new Date(input.expiresAt).toISOString()
    : new Date(Date.now() + durationHours * 3600 * 1000).toISOString();

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  if (IS_SQLITE && sqlite) {
    sqlite
      .prepare(
        `INSERT INTO case_shares (id, study_id, token, password_hash, password_hint, expires_at, duration_hours, max_views, view_count, is_active, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`
      )
      .run(
        id,
        study.id,
        token,
        passwordHash,
        input.passwordHint || null,
        expiresAt,
        durationHours,
        input.maxViews || null,
        userId || null,
        now,
        now
      );
  } else {
    await db.insert(caseShares).values({
      id: id as any,
      studyId: study.id as any,
      token,
      passwordHash,
      passwordHint: input.passwordHint || null,
      expiresAt: expiresAt as any,
      durationHours,
      maxViews: input.maxViews || null,
      viewCount: 0,
      isActive: true,
      createdBy: userId as any,
      createdAt: now as any,
      updatedAt: now as any,
    });
  }

  await logAudit({
    userId,
    action: 'CREATE_CASE_SHARE',
    entityType: 'Study',
    entityId: study.accessionNumber,
    details: `Created consultant share token valid until ${expiresAt} (${durationHours}h)`,
  });

  const baseUrl = config.appUrl;
  const shareUrl = `${baseUrl}/share/${token}`;

  return {
    id,
    studyId: study.id,
    token,
    passwordPin,
    passwordHint: input.passwordHint || undefined,
    expiresAt,
    durationHours,
    shareUrl,
  };
}

export async function getPublicShareMeta(token: string) {
  let share: any = null;
  if (IS_SQLITE && sqlite) {
    share = sqlite.prepare('SELECT * FROM case_shares WHERE token = ?').get(token);
  } else {
    const rows = await db.select().from(caseShares).where(eq(caseShares.token, token)).limit(1);
    share = rows[0];
  }

  if (!share) {
    return { status: 'not_found' as const };
  }

  const isExpired = new Date(share.expires_at || share.expiresAt).getTime() <= Date.now();
  const isRevoked = !share.is_active && share.isActive !== 1 && share.isActive !== true;
  const isMaxedOut = Boolean(share.max_views && (share.view_count || share.viewCount) >= share.max_views);

  if (isRevoked || isExpired || isMaxedOut) {
    return {
      status: 'expired_or_invalid' as const,
      reason: isRevoked ? 'revoked' : isMaxedOut ? 'max_views_reached' : 'expired',
    };
  }

  // Study preview without leaking PHI
  let preview: any = null;
  try {
    const studyId = share.study_id || share.studyId;
    const [st] = await db.select().from(studies).where(eq(studies.id, studyId as any)).limit(1);
    if (st) {
      preview = { modality: st.modality, scanType: st.scanType, bodyPart: st.bodyPart };
    }
  } catch {}

  return {
    status: 'valid' as const,
    token: share.token,
    passwordHint: share.password_hint || share.passwordHint || undefined,
    expiresAt: share.expires_at || share.expiresAt,
    studyPreview: preview,
  };
}

export async function verifyConsultantShare(token: string, passwordAttempt: string, ip?: string) {
  let share: any = null;
  if (IS_SQLITE && sqlite) {
    share = sqlite.prepare('SELECT * FROM case_shares WHERE token = ?').get(token);
  } else {
    const rows = await db.select().from(caseShares).where(eq(caseShares.token, token)).limit(1);
    share = rows[0];
  }

  if (!share) return { success: false, error: 'Share link not found' };

  const expiresAt = share.expires_at || share.expiresAt;
  const isExpired = new Date(expiresAt).getTime() <= Date.now();
  const isRevoked = !share.is_active && share.isActive !== 1 && share.isActive !== true;
  if (isRevoked || isExpired) {
    return { success: false, error: 'This share link has expired or been revoked.' };
  }

  const passwordHash = share.password_hash || share.passwordHash;
  const isValid = await verifyPassword(passwordAttempt.trim(), passwordHash);
  if (!isValid) {
    return { success: false, error: 'Invalid PIN / Password. Please check with your colleague.' };
  }

  // Increment view count
  const newViews = (share.view_count ?? share.viewCount ?? 0) + 1;
  const now = new Date().toISOString();
  if (IS_SQLITE && sqlite) {
    sqlite.prepare('UPDATE case_shares SET view_count = ?, updated_at = ? WHERE id = ?').run(newViews, now, share.id);
  } else {
    await db.update(caseShares).set({ viewCount: newViews, updatedAt: now as any }).where(eq(caseShares.id, share.id));
  }

  await logAudit({
    action: 'CONSULTANT_SHARE_ACCESSED',
    entityType: 'Study',
    entityId: share.study_id || share.studyId,
    details: `Consultant unlocked case share [token: ${token.substring(0, 8)}...] from IP ${ip || 'unknown'}`,
  });

  const sessionProof = createShareSessionProof(token, share.id, expiresAt);
  return { success: true, sessionProof, expiresAt };
}

export async function getSharedStudyDetails(token: string, sessionProof?: string) {
  if (!verifyShareSessionProof(token, sessionProof)) {
    throw new Error('Unauthorized or expired consultant session proof');
  }

  let share: any = null;
  if (IS_SQLITE && sqlite) {
    share = sqlite.prepare('SELECT * FROM case_shares WHERE token = ?').get(token);
  } else {
    const rows = await db.select().from(caseShares).where(eq(caseShares.token, token)).limit(1);
    share = rows[0];
  }

  if (!share || (!share.is_active && share.isActive !== 1 && share.isActive !== true)) {
    throw new Error('Share link is no longer active');
  }

  const studyId = share.study_id || share.studyId;
  const [study] = await db.select().from(studies).where(eq(studies.id, studyId as any)).limit(1);
  if (!study) throw new Error('Study record not found');

  const [patient] = await db.select().from(patients).where(eq(patients.id, study.patientId as any)).limit(1);
  const [report] = await db.select().from(reports).where(eq(reports.studyId, study.id as any)).limit(1);

  // Author details (PGR or reporting radiologist)
  let authorName = 'PGR Radiologist';
  if (report?.pgrAuthorId || study.assignedRadiologistId) {
    const authorId = report?.pgrAuthorId || study.assignedRadiologistId;
    const [u] = await db.select().from(users).where(eq(users.id, authorId as any)).limit(1);
    if (u) authorName = u.name;
  }

  const manifest = await getStudyManifest(study.accessionNumber, { modality: study.modality });

  return {
    share: {
      expiresAt: share.expires_at || share.expiresAt,
      viewCount: share.view_count ?? share.viewCount ?? 0,
      createdAt: share.created_at || share.createdAt,
    },
    study: {
      id: study.id,
      accessionNumber: study.accessionNumber,
      modality: study.modality,
      scanType: study.scanType,
      bodyPart: study.bodyPart,
      priority: study.priority,
      scheduledAt: study.scheduledAt,
      clinicalHistory: study.clinicalHistory || report?.clinicalHistory || '',
    },
    patient: {
      fullName: patient?.fullName || 'Patient',
      mrNumber: patient?.mrNumber || '',
      age: patient?.age ?? 30,
      gender: patient?.gender || 'Unknown',
    },
    report: {
      id: report?.id,
      technique: report?.technique || '',
      findings: report?.findings || '',
      impression: report?.impression || '',
      status: report?.status || 'draft',
      criticalFinding: Boolean(report?.criticalFinding),
      authorName,
      signedAt: report?.signedAt,
    },
    series: manifest?.series || [],
    source: manifest?.source || 'local',
  };
}

export async function listSharesForStudy(studyId: string) {
  if (IS_SQLITE && sqlite) {
    return sqlite
      .prepare('SELECT id, token, password_hint, expires_at, duration_hours, view_count, is_active, created_at FROM case_shares WHERE study_id = ? ORDER BY created_at DESC')
      .all(studyId);
  }
  return db
    .select({
      id: caseShares.id,
      token: caseShares.token,
      passwordHint: caseShares.passwordHint,
      expiresAt: caseShares.expiresAt,
      durationHours: caseShares.durationHours,
      viewCount: caseShares.viewCount,
      isActive: caseShares.isActive,
      createdAt: caseShares.createdAt,
    })
    .from(caseShares)
    .where(eq(caseShares.studyId, studyId as any))
    .orderBy(desc(caseShares.createdAt));
}

export async function revokeCaseShare(shareId: string, userId: string) {
  const now = new Date().toISOString();
  if (IS_SQLITE && sqlite) {
    sqlite.prepare('UPDATE case_shares SET is_active = 0, updated_at = ? WHERE id = ?').run(now, shareId);
  } else {
    await db.update(caseShares).set({ isActive: false, updatedAt: now as any }).where(eq(caseShares.id, shareId as any));
  }
  await logAudit({
    userId,
    action: 'REVOKE_CASE_SHARE',
    entityType: 'CaseShare',
    entityId: shareId,
    details: `Revoked case share link ID ${shareId}`,
  });
  return { success: true };
}
