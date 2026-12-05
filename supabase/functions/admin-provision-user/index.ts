import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

type ProvisionRequest = {
  email?: unknown;
  fullName?: unknown;
  role?: unknown;
  lodgeId?: unknown;
  institutionId?: unknown;
  jurisdictionId?: unknown;
  officeId?: unknown;
  employeeNumber?: unknown;
  jobTitle?: unknown;
  reason?: unknown;
  idempotencyKey?: unknown;
};

const provisionableRoles = ["RECEPTIONIST", "COUNCIL_OFFICER", "TRA_OFFICER"] as const;
type ProvisionableRole = (typeof provisionableRoles)[number];
const isProvisionableRole = (value: unknown): value is ProvisionableRole =>
  provisionableRoles.some((role) => role === value);

type Jurisdiction = {
  id: string;
  parent_id: string | null;
  level: "REGION" | "DISTRICT" | "COUNCIL" | "WARD";
  name: string;
  active: boolean;
};

const errorResponse = (status: number, error: string) => Response.json({ error }, { status });
const accepted = (invitationId: string) =>
  Response.json({ invitationId, message: "Invitation queued." }, { status: 202 });

async function requestFingerprint(value: string) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    if (request.method !== "POST") return errorResponse(405, "Method not allowed.");

    let body: ProvisionRequest;
    try {
      body = await request.json();
    } catch {
      return errorResponse(400, "Invalid request body.");
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const role = isProvisionableRole(body.role) ? body.role : null;
    const lodgeId = typeof body.lodgeId === "string" ? body.lodgeId : null;
    const institutionId = typeof body.institutionId === "string" ? body.institutionId : null;
    const jurisdictionId = typeof body.jurisdictionId === "string" ? body.jurisdictionId : null;
    const officeId = typeof body.officeId === "string" ? body.officeId : null;
    const employeeNumber = typeof body.employeeNumber === "string" ? body.employeeNumber.trim() : "";
    const jobTitle = typeof body.jobTitle === "string" ? body.jobTitle.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      fullName.length < 2 ||
      fullName.length > 120 ||
      !role ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey) ||
      employeeNumber.length > 80 ||
      jobTitle.length > 120 ||
      (reason.length > 0 && (reason.length < 3 || reason.length > 500))
    ) {
      return errorResponse(400, "Enter valid account details and an eligible role.");
    }

    const callerId = context.userClaims?.id;
    if (!callerId) return errorResponse(401, "Authentication is required.");

    const fingerprint = await requestFingerprint(
      JSON.stringify({
        callerId,
        email,
        fullName,
        role,
        lodgeId,
        institutionId,
        jurisdictionId,
        officeId,
        employeeNumber,
        jobTitle,
        reason,
      }),
    );
    const { data: isAdmin, error: adminError } = await context.supabase.rpc("assert_admin_mfa");
    const isSystemAdmin = !adminError && isAdmin === true;
    if (isSystemAdmin && reason.length < 3) {
      return errorResponse(400, "Provide an audit reason for this invitation.");
    }
    if (!isSystemAdmin) {
      if (role !== "RECEPTIONIST" || !lodgeId) {
        return errorResponse(403, "An active system administrator is required for this role.");
      }
      const { data: isOwner, error: ownerError } = await context.supabase.rpc("assert_lodge_owner", {
        p_lodge: lodgeId,
      });
      if (ownerError || isOwner !== true) return errorResponse(403, "Authorized lodge-owner access is required.");
    }
    if (role === "RECEPTIONIST" && !lodgeId) {
      return errorResponse(400, "A lodge is required for a receptionist account.");
    }

    const { data: existingInvitation, error: invitationLookupError } = await context.supabase
      .from("user_invitations")
      .select("id,email,intended_role,lodge_id,created_by,status,auth_user_id,request_fingerprint")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (invitationLookupError) return errorResponse(503, "Invitation processing is temporarily unavailable.");
    if (existingInvitation) {
      if (
        existingInvitation.request_fingerprint !== fingerprint
      ) {
        return errorResponse(409, "The idempotency key was already used for a different request.");
      }
      const { data: auditRecord, error: auditLookupError } = await context.supabase
        .from("administrative_audit_logs")
        .select("id")
        .eq("actor_id", callerId)
        .eq("action", "USER_INVITED")
        .eq("target_id", existingInvitation.auth_user_id)
        .contains("details", { invitation_id: existingInvitation.id })
        .maybeSingle();
      if (auditLookupError) return errorResponse(503, "Invitation verification is temporarily unavailable.");
      if (!auditRecord) {
        const { error: auditError } = await context.supabaseAdmin
          .from("administrative_audit_logs")
          .insert({
            actor_id: callerId,
            action: "USER_INVITED",
            target_type: "profile",
            target_id: existingInvitation.auth_user_id,
            reason: reason || (role === "RECEPTIONIST" ? "Lodge receptionist invitation" : "Authorized officer invitation"),
            details: { role, lodge_id: lodgeId, invitation_id: existingInvitation.id },
          });
        if (auditError) return errorResponse(503, "Invitation was created but the audit record could not be saved.");
      }
      return accepted(existingInvitation.id);
    }

    let profileScope: Record<string, unknown> = {};
    let assignment: { table: string; values: Record<string, unknown> } | null = null;
    if (role === "RECEPTIONIST") {
      if (!jobTitle) return errorResponse(400, "Enter the receptionist's job title.");
      const { data: lodge, error: lodgeError } = await context.supabaseAdmin
        .from("lodges")
        .select("id,status")
        .eq("id", lodgeId)
        .maybeSingle();
      if (lodgeError) return errorResponse(503, "Lodge verification is temporarily unavailable.");
      if (!lodge || lodge.status !== "ACTIVE") return errorResponse(400, "Select an active lodge.");
      profileScope = { lodge_id: lodgeId, employee_number: employeeNumber || null };
    } else if (role === "COUNCIL_OFFICER") {
      if (!isSystemAdmin || !institutionId || !jurisdictionId) {
        return errorResponse(400, "A verified council institution and jurisdiction are required.");
      }
      const { data: institution, error: institutionError } = await context.supabaseAdmin
        .from("government_institutions")
        .select("id,institution_type,verified,active")
        .eq("id", institutionId)
        .maybeSingle();
      if (institutionError) return errorResponse(503, "Institution verification is temporarily unavailable.");
      if (
        !institution ||
        !institution.active ||
        !institution.verified ||
        !["COUNCIL", "OTHER"].includes(institution.institution_type)
      ) {
        return errorResponse(400, "Select an active, verified council institution.");
      }

      const chain: Jurisdiction[] = [];
      const visited = new Set<string>();
      let nextId: string | null = jurisdictionId;
      while (nextId) {
        if (visited.has(nextId) || chain.length >= 4) {
          return errorResponse(400, "The jurisdiction hierarchy is invalid.");
        }
        visited.add(nextId);
        const nodeResult = await context.supabaseAdmin
          .from("geographic_jurisdictions")
          .select("id,parent_id,level,name,active")
          .eq("id", nextId)
          .maybeSingle();
        if (nodeResult.error) return errorResponse(503, "Jurisdiction verification is temporarily unavailable.");
        const node: Jurisdiction | null = nodeResult.data as Jurisdiction | null;
        if (!node || !node.active) return errorResponse(400, "Select an active jurisdiction.");
        chain.push(node);
        nextId = node.parent_id;
      }
      const council = chain.find((node) => node.id === jurisdictionId);
      const region = chain.find((node) => node.level === "REGION");
      if (!council || council.level !== "COUNCIL" || !region) {
        return errorResponse(400, "The officer must be assigned to a council within a region.");
      }
      profileScope = { region: region.name, council: council.name };
      assignment = {
        table: "government_officer_assignments",
        values: {
          user_id: null,
          institution_id: institutionId,
          jurisdiction_id: jurisdictionId,
          employee_number: employeeNumber,
          job_title: jobTitle,
          active: true,
          verified_by: callerId,
          verified_at: new Date().toISOString(),
        },
      };
    } else {
      if (!isSystemAdmin || !officeId || !jurisdictionId) {
        return errorResponse(400, "An active TRA office and jurisdiction are required.");
      }
      const { data: office, error: officeError } = await context.supabaseAdmin
        .from("tra_offices")
        .select("id,region,active")
        .eq("id", officeId)
        .maybeSingle();
      if (officeError) return errorResponse(503, "TRA office verification is temporarily unavailable.");
      if (!office || !office.active) return errorResponse(400, "Select an active TRA office.");

      const chain: Jurisdiction[] = [];
      const visited = new Set<string>();
      let nextId: string | null = jurisdictionId;
      while (nextId) {
        if (visited.has(nextId) || chain.length >= 4) {
          return errorResponse(400, "The jurisdiction hierarchy is invalid.");
        }
        visited.add(nextId);
        const nodeResult = await context.supabaseAdmin
          .from("geographic_jurisdictions")
          .select("id,parent_id,level,name,active")
          .eq("id", nextId)
          .maybeSingle();
        if (nodeResult.error) return errorResponse(503, "Jurisdiction verification is temporarily unavailable.");
        const node: Jurisdiction | null = nodeResult.data as Jurisdiction | null;
        if (!node || !node.active) return errorResponse(400, "Select an active jurisdiction.");
        chain.push(node);
        nextId = node.parent_id;
      }
      const region = chain.find((node) => node.level === "REGION");
      if (!region || office.region !== region.name) {
        return errorResponse(400, "The assigned jurisdiction does not match the TRA office region.");
      }
      profileScope = { region: region.name };
      assignment = {
        table: "tra_officer_assignments",
        values: {
          user_id: null,
          office_id: officeId,
          jurisdiction_id: jurisdictionId,
          employee_number: employeeNumber,
          job_title: jobTitle,
          active: true,
          verified_by: callerId,
          verified_at: new Date().toISOString(),
        },
      };
    }
    if (role !== "RECEPTIONIST" && (!employeeNumber || !jobTitle)) {
      return errorResponse(400, "An employee number and job title are required for government roles.");
    }

    let authUser: {
      id: string;
      email?: string | null;
      email_confirmed_at?: string | null;
      app_metadata?: Record<string, unknown>;
    } | null = null;
    let createdAuthUser = false;
    const provisionMarker = "lodgeledger_provision_fingerprint";
    for (let page = 1; page <= 50 && !authUser; page += 1) {
      const { data, error } = await context.supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) return errorResponse(503, "Invitation processing is temporarily unavailable.");
      authUser =
        data.users.find((candidate) => candidate.email?.toLowerCase() === email) ?? null;
      if (data.users.length < 1000) break;
    }
    if (!authUser) {
      const redirectTo = Deno.env.get("USER_INVITE_REDIRECT_URL");
      if (!redirectTo) return errorResponse(503, "Invitation processing is not configured.");
      const inviteResult = await context.supabaseAdmin.auth.admin.inviteUserByEmail(
        email,
        { redirectTo },
      );
      if (inviteResult.error || !inviteResult.data.user) {
        return errorResponse(502, "An invitation could not be sent. Try again later.");
      }
      authUser = inviteResult.data.user;
      const { data: markedUser, error: markerError } =
        await context.supabaseAdmin.auth.admin.updateUserById(authUser.id, {
          app_metadata: {
            ...authUser.app_metadata,
            [provisionMarker]: fingerprint,
          },
        });
      if (markerError || !markedUser.user) {
        return errorResponse(503, "Invitation verification is temporarily unavailable.");
      }
      authUser = markedUser.user;
      createdAuthUser = true;
    }
    if (!authUser) return errorResponse(503, "Account setup is temporarily unavailable.");

    let verified = Boolean(authUser.email_confirmed_at);
    const { data: profile, error: profileError } = await context.supabaseAdmin
      .from("profiles")
      .select("user_id,role,email")
      .eq("user_id", authUser.id)
      .maybeSingle();
    if (profileError) return errorResponse(503, "Account setup is temporarily unavailable.");
    if (
      profile &&
      (profile.role !== role || profile.email?.toLowerCase() !== email)
    ) {
      return errorResponse(409, "This email is already associated with a different account.");
    }
    if (!profile && !createdAuthUser) {
      if (authUser.app_metadata?.[provisionMarker] !== fingerprint) {
        return errorResponse(409, "This email already has an Auth identity. Ask an administrator to reconcile the account.");
      }
    }
    if (
      profile &&
      !isSystemAdmin &&
      role === "RECEPTIONIST" &&
      authUser.app_metadata?.[provisionMarker] !== fingerprint
    ) {
      return errorResponse(409, "This account already exists. Manage its lodge access from the staff page.");
    }
    if (!profile) {
      const { error } = await context.supabaseAdmin.from("profiles").insert({
        user_id: authUser.id,
        email,
        email_verified: verified,
        full_name: fullName,
        role,
        account_status: verified ? "ACTIVE" : "PENDING_VERIFICATION",
        created_by: callerId,
        ...profileScope,
      });
      if (error) return errorResponse(503, "Account setup is temporarily unavailable.");
    }

    if (role === "RECEPTIONIST") {
      const { error } = await context.supabaseAdmin.from("lodge_memberships").upsert({
        lodge_id: lodgeId,
        user_id: authUser.id,
        membership_role: "RECEPTIONIST",
        status: "ACTIVE",
        assigned_by: callerId,
      });
      if (error) return errorResponse(503, "Lodge access setup is temporarily unavailable.");
      const { error: staffError } = await context.supabaseAdmin.from("staff_members").upsert({
        lodge_id: lodgeId,
        user_id: authUser.id,
        job_title: jobTitle,
        active: true,
      }, { onConflict: "lodge_id,user_id" });
      if (staffError) return errorResponse(503, "Lodge staff record setup is temporarily unavailable.");
    } else if (assignment) {
      const values = { ...(assignment.values as Record<string, unknown>), user_id: authUser.id };
      const { error } = await context.supabaseAdmin.from(assignment.table).upsert(values, {
        onConflict:
          role === "COUNCIL_OFFICER"
            ? "user_id,institution_id,jurisdiction_id"
            : "user_id,office_id,jurisdiction_id",
      });
      if (error) return errorResponse(503, "Jurisdiction access setup is temporarily unavailable.");
    }

    const { data: latestAuthUser, error: latestAuthError } =
      await context.supabaseAdmin.auth.admin.getUserById(authUser.id);
    if (latestAuthError || !latestAuthUser.user) {
      return errorResponse(503, "Invitation verification is temporarily unavailable.");
    }
    verified = Boolean(latestAuthUser.user.email_confirmed_at);
    if (verified) {
      const { error } = await context.supabaseAdmin.from("profiles")
        .update({ email_verified: true, account_status: "ACTIVE" })
        .eq("user_id", authUser.id)
        .eq("account_status", "PENDING_VERIFICATION");
      if (error) return errorResponse(503, "Account activation is temporarily unavailable.");
    }

    const { data: invitation, error: invitationError } = await context.supabaseAdmin
      .from("user_invitations")
      .insert({
        auth_user_id: authUser.id,
        email,
        intended_role: role,
        lodge_id: lodgeId,
        created_by: callerId,
        idempotency_key: idempotencyKey,
        request_fingerprint: fingerprint,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        status: verified ? "ACCEPTED" : "PENDING",
        accepted_at: verified ? new Date().toISOString() : null,
      })
      .select("id")
      .single();
    if (invitationError || !invitation) {
      return errorResponse(503, "Invitation record could not be saved. Retry with the same idempotency key.");
    }

    if (!verified) {
      const { data: finalAuthUser, error: finalAuthError } =
        await context.supabaseAdmin.auth.admin.getUserById(authUser.id);
      if (finalAuthError || !finalAuthUser.user) {
        return errorResponse(503, "Invitation verification is temporarily unavailable.");
      }
      if (finalAuthUser.user.email_confirmed_at) {
        const { error: activationError } = await context.supabaseAdmin.from("profiles")
          .update({ email_verified: true, account_status: "ACTIVE" })
          .eq("user_id", authUser.id)
          .eq("account_status", "PENDING_VERIFICATION");
        if (activationError) return errorResponse(503, "Account activation is temporarily unavailable.");
        const { error: invitationUpdateError } = await context.supabaseAdmin.from("user_invitations")
          .update({ status: "ACCEPTED", accepted_at: new Date().toISOString() })
          .eq("id", invitation.id)
          .eq("status", "PENDING");
        if (invitationUpdateError) return errorResponse(503, "Invitation activation is temporarily unavailable.");
      }
    }

    const { error: auditError } = await context.supabaseAdmin
      .from("administrative_audit_logs")
      .insert({
        actor_id: callerId,
        action: "USER_INVITED",
        target_type: "profile",
        target_id: authUser.id,
        reason: reason || (role === "RECEPTIONIST" ? "Lodge receptionist invitation" : "Authorized officer invitation"),
        details: { role, lodge_id: lodgeId, invitation_id: invitation.id },
      });
    if (auditError) return errorResponse(503, "Invitation was created but the audit record could not be saved.");

    return accepted(invitation.id);
  }),
};
