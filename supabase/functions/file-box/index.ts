// 임시 수업 파일함 서버 함수
// 학생: 수업 코드 확인 → 파일 목록 → 몇 분짜리 임시 다운로드 주소
// 강사: 통행증(admin_login으로 받은 것)으로 수업 만들기, 연장, 삭제, GitHub 열쇠 등록
// 정리: pg_cron이 한 시간마다 cleanup 호출 → 기간 지난 수업과 GitHub 파일 삭제
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const TAG_PREFIX = "fb-";
const FAIL_LIMIT = 30; // 같은 IP에서 10분에 30번 틀리면 10분 막기 (한 반이 같은 인터넷을 쓰므로 넉넉하게)

function clientIp(req: Request) {
  const h = req.headers;
  const v = h.get("cf-connecting-ip") || h.get("x-real-ip") ||
    (h.get("x-forwarded-for") || "").split(",")[0];
  return (v || "none").trim().slice(0, 64) || "none";
}

async function config() {
  const { data } = await db.from("fb_config").select("*").eq("id", 1).single();
  return data as { gh_owner: string; gh_repo: string; gh_token: string | null; cleanup_secret: string };
}

async function gh(cfg: Awaited<ReturnType<typeof config>>, path: string, init: RequestInit = {}) {
  return await fetch(`https://api.github.com/repos/${cfg.gh_owner}/${cfg.gh_repo}${path}`, {
    ...init,
    headers: {
      "Authorization": `Bearer ${cfg.gh_token}`,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "class-file-box",
      ...(init.headers || {}),
    },
  });
}

// 저장소의 모든 Release (임시 보관 대상만)
async function listReleases(cfg: Awaited<ReturnType<typeof config>>) {
  const out: any[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await gh(cfg, `/releases?per_page=100&page=${page}`);
    if (!r.ok) throw new Error(`github_${r.status}`);
    const arr = await r.json();
    out.push(...arr.filter((x: any) => String(x.tag_name || "").startsWith(TAG_PREFIX)));
    if (arr.length < 100) break;
  }
  return out;
}

async function releaseByTag(cfg: Awaited<ReturnType<typeof config>>, tag: string) {
  const all = await listReleases(cfg);
  return all.find((x) => x.tag_name === tag) || null;
}

const assetsOf = (rel: any) =>
  (rel?.assets || [])
    .filter((a: any) => a.state === "uploaded")
    .map((a: any) => ({ id: a.id, name: a.name, size: a.size }));

async function deleteRelease(cfg: Awaited<ReturnType<typeof config>>, rel: any) {
  if (!rel) return;
  await gh(cfg, `/releases/${rel.id}`, { method: "DELETE" });
  await gh(cfg, `/git/refs/tags/${encodeURIComponent(rel.tag_name)}`, { method: "DELETE" });
}

async function tokenOk(token: unknown) {
  if (typeof token !== "string") return false;
  const { data } = await db.rpc("_pin_ok", { p_pin: token });
  return data === true;
}

// 학생 코드 확인 (틀린 횟수는 IP별로 DB에 남김)
async function checkCode(req: Request, code: unknown) {
  const ip = clientIp(req);
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { count } = await db.from("fb_fails").select("*", { count: "exact", head: true })
    .eq("ip", ip).gt("at", since);
  if ((count || 0) >= FAIL_LIMIT) return { blocked: true as const };
  const c = String(code || "").replace(/\D/g, "");
  if (c.length === 6) {
    const { data } = await db.from("fb_classes").select("*").eq("code", c)
      .gt("expires_at", new Date().toISOString()).limit(1);
    if (data && data.length) return { cls: data[0] };
  }
  await db.from("fb_fails").insert({ ip });
  await db.from("fb_fails").delete().lt("at", new Date(Date.now() - 86400000).toISOString());
  return { wrong: true as const };
}

async function newCode() {
  for (let i = 0; i < 30; i++) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
    const c = String(n);
    const { data } = await db.from("fb_classes").select("id").eq("code", c).limit(1);
    if (!data || !data.length) return c;
  }
  throw new Error("code_fail");
}

function randomTag() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  const d = new Date(Date.now() + 9 * 3600000).toISOString().slice(2, 10).replace(/-/g, "");
  return `${TAG_PREFIX}${d}-${[...b].map((x) => x.toString(36).padStart(2, "0")).join("").slice(0, 8)}`;
}

const clampDays = (d: unknown) => {
  const n = Number(d);
  if (!isFinite(n)) return 3;
  return Math.min(30, Math.max(0.25, n));
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const action = String(body.action || "");

  try {
    // ───── 학생 ─────
    if (action === "open") {
      const r = await checkCode(req, body.code);
      if ("blocked" in r) return json({ error: "blocked" });
      if ("wrong" in r) return json({ error: "wrong" });
      const cfg = await config();
      if (!cfg.gh_token) return json({ name: r.cls.name, files: [] });
      const rel = await releaseByTag(cfg, r.cls.tag);
      return json({ name: r.cls.name, files: assetsOf(rel) });
    }

    if (action === "download") {
      const r = await checkCode(req, body.code);
      if ("blocked" in r) return json({ error: "blocked" });
      if ("wrong" in r) return json({ error: "wrong" });
      const cfg = await config();
      const rel = await releaseByTag(cfg, r.cls.tag);
      const asset = assetsOf(rel).find((a: any) => String(a.id) === String(body.asset_id));
      if (!asset) return json({ error: "no_file" });
      const g = await gh(cfg, `/releases/assets/${asset.id}`, {
        headers: { "Accept": "application/octet-stream" },
        redirect: "manual",
      });
      const url = g.headers.get("location");
      await g.body?.cancel();
      if (!url) return json({ error: `github_${g.status}` });
      return json({ url });
    }

    // ───── 자동 정리 (pg_cron) ─────
    if (action === "cleanup") {
      const cfg = await config();
      if (body.secret !== cfg.cleanup_secret) return json({ error: "forbidden" }, 403);
      const now = new Date().toISOString();
      const { data: expired } = await db.from("fb_classes").select("*").lte("expires_at", now);
      const { data: alive } = await db.from("fb_classes").select("tag").gt("expires_at", now);
      const aliveTags = new Set((alive || []).map((x: any) => x.tag));
      let removed = 0;
      if (cfg.gh_token) {
        const rels = await listReleases(cfg);
        for (const rel of rels) {
          const age = Date.now() - new Date(rel.created_at).getTime();
          // 살아 있는 수업이 아니고, 만든 지 2시간이 지난 임시 Release는 지워요
          if (!aliveTags.has(rel.tag_name) && age > 2 * 3600000) {
            await deleteRelease(cfg, rel);
            removed++;
          }
        }
      }
      if (expired && expired.length) {
        await db.from("fb_classes").delete().in("id", expired.map((x: any) => x.id));
      }
      return json({ ok: true, expired: expired?.length || 0, releases_removed: removed });
    }

    // ───── 강사 (통행증 필요) ─────
    if (!(await tokenOk(body.token))) return json({ error: "need_login" });
    const cfg = await config();

    if (action === "admin_status") {
      let repo = "no_token";
      if (cfg.gh_token) {
        const r = await gh(cfg, "");
        repo = r.ok ? ((await r.json()).private ? "ok" : "public_repo") : `github_${r.status}`;
      }
      return json({ owner: cfg.gh_owner, repo_name: cfg.gh_repo, repo });
    }

    if (action === "admin_set_token") {
      const t = String(body.gh_token || "").trim();
      if (t.length < 20) return json({ error: "short" });
      const test = await fetch(`https://api.github.com/repos/${cfg.gh_owner}/${cfg.gh_repo}`, {
        headers: { "Authorization": `Bearer ${t}`, "Accept": "application/vnd.github+json", "User-Agent": "class-file-box" },
      });
      if (!test.ok) return json({ error: `github_${test.status}` });
      await db.from("fb_config").update({ gh_token: t }).eq("id", 1);
      return json({ ok: true });
    }

    if (action === "admin_list") {
      const { data } = await db.from("fb_classes").select("*")
        .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false });
      let rels: any[] = [];
      if (cfg.gh_token) { try { rels = await listReleases(cfg); } catch { rels = []; } }
      const classes = (data || []).map((c: any) => {
        const rel = rels.find((x) => x.tag_name === c.tag);
        return { ...c, files: assetsOf(rel), draft: !!rel?.draft, has_release: !!rel, release_url: rel?.html_url || "" };
      });
      return json({ classes, owner: cfg.gh_owner, repo_name: cfg.gh_repo });
    }

    if (action === "admin_create") {
      const name = String(body.name || "").trim().slice(0, 60) || "수업 파일";
      const days = clampDays(body.days);
      const code = await newCode();
      const tag = randomTag();
      const expires_at = new Date(Date.now() + days * 86400000).toISOString();
      const { data, error } = await db.from("fb_classes").insert({ name, code, tag, expires_at }).select().single();
      if (error) return json({ error: "db" });
      return json({ cls: data, owner: cfg.gh_owner, repo_name: cfg.gh_repo });
    }

    if (action === "admin_extend") {
      const { data: c } = await db.from("fb_classes").select("*").eq("id", body.id).single();
      if (!c) return json({ error: "no_class" });
      const base = Math.max(Date.now(), new Date(c.expires_at).getTime());
      const exp = new Date(Math.min(base + clampDays(body.days) * 86400000, Date.now() + 30 * 86400000)).toISOString();
      await db.from("fb_classes").update({ expires_at: exp }).eq("id", c.id);
      return json({ ok: true, expires_at: exp });
    }

    if (action === "admin_publish") {
      const { data: c } = await db.from("fb_classes").select("*").eq("id", body.id).single();
      if (!c) return json({ error: "no_class" });
      const rel = await releaseByTag(cfg, c.tag);
      if (!rel) return json({ error: "no_release" });
      if (!rel.draft) return json({ ok: true });
      const r = await gh(cfg, `/releases/${rel.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft: false, tag_name: c.tag }),
      });
      return json(r.ok ? { ok: true } : { error: `github_${r.status}` });
    }

    if (action === "admin_delete") {
      const { data: c } = await db.from("fb_classes").select("*").eq("id", body.id).single();
      if (!c) return json({ ok: true });
      if (cfg.gh_token) {
        const rel = await releaseByTag(cfg, c.tag);
        await deleteRelease(cfg, rel);
      }
      await db.from("fb_classes").delete().eq("id", c.id);
      return json({ ok: true });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
