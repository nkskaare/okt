import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { basicAuth } from "hono/basic-auth";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { Conflict, Invalid, NotAvailable, NotFound, type Diary } from "./core/diary.ts";
import { ServiceError, UnreadableFile } from "./core/ports.ts";
import type { Plan, Session } from "./core/types.ts";
import { Bucket, Focus, Period, Range, Views } from "./core/views.ts";

// Only the outline. The spec's validator checks what is inside a session.
const session = z.looseObject({ id: z.string(), start: z.string() }).transform((s) => s as unknown as Session);
const aliases = z.array(z.strictObject({ name: z.string().trim().min(1).max(100), exercise: z.string() })).max(50).default([]);
const bodyMass = z.number().positive().optional();
const revision = z.coerce.number().int();
const timeZone = z.string().refine((zone) => {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: zone }));
  } catch {
    return false;
  }
}, "is not a time zone");
const Interpret = z.object({
  said: z.array(z.object({ from: z.enum(["user", "app"]), text: z.string().trim().min(1).max(10_000) })).min(1).max(50),
  timeZone,
  current: session.optional(),
  logId: z.string().optional(),
});

const plan = z.looseObject({ plan: z.string(), packs: z.array(z.string()), sessions: z.array(z.looseObject({ id: z.string() })).optional(), blocks: z.array(z.string()).optional() }).transform((p) => p as unknown as Plan);

const Readings = z.object({
  measurements: z.array(z.strictObject({ at: z.string(), dimension: z.string(), value: z.number(), unit: z.string().optional(), source: z.string().optional() })).min(1).max(1000),
});
const limit = (fallback: number) => z.coerce.number().int().min(1).max(10_000).default(fallback);

export function createApp(diary: Diary, options: { password?: string; webRoot?: string } = {}) {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ ok: true }));
  if (options.password) app.use(basicAuth({ username: "okt", password: options.password }));

  app.use("/api/*", async (c, next) => {
    // Another website can only send these types after asking permission, which is never given.
    if (["POST", "PUT"].includes(c.req.method) && !/^(application\/(json|octet-stream)|audio\/)/.test(c.req.header("content-type") ?? "")) {
      return c.json({ error: "Send JSON, audio, or a file as application/octet-stream." }, 415);
    }
    c.header("cache-control", "no-store");
    return next();
  });
  app.use("/api/*", bodyLimit({ maxSize: 25 * 1024 * 1024 }));

  app.get("/api/overview", async (c) => c.json(await diary.overview()));
  app.get("/api/sessions", async (c) => c.json(await diary.sessions(limit(100).parse(c.req.query("limit")))));
  app.get("/api/calendar", async (c) => c.json(await diary.briefs()));
  app.get("/api/sessions/:id", async (c) => c.json(await diary.session(c.req.param("id"))));
  app.get("/api/analytics", async (c) => {
    const { from, to, part, exercise, ...query } = c.req.query();
    const asked = z.object({ period: z.union([Period, Range]), bucket: Bucket.optional(), focus: Focus.optional(), timeZone }).parse({ ...query, ...(part && { focus: { part, exercise } }), ...(from && { period: { from, to } }) });
    return c.json(await diary.analytics({ period: asked.period, bucket: asked.bucket, sports: c.req.queries("sport") ?? [] }, asked.timeZone, asked.focus));
  });
  app.post("/api/interpret", async (c) => {
    const { said, timeZone, current, logId } = Interpret.parse(await c.req.json());
    return c.json(await diary.interpret(said, timeZone, current, logId));
  });
  app.get("/api/transcribe", async (c) => c.json({ problem: await diary.speechProblem() }));
  app.post("/api/transcribe", async (c) =>
    c.json({ text: await diary.transcribe(new Uint8Array(await c.req.arrayBuffer()), c.req.header("content-type")!) }));
  app.post("/api/sessions", async (c) => {
    const body = z.object({ session, aliases, bodyMass }).parse(await c.req.json());
    return c.json(await diary.add(body.session, body.aliases, body.bodyMass), 201);
  });
  app.put("/api/sessions/:id", async (c) => {
    const body = z.object({ session, aliases, bodyMass, revision }).parse(await c.req.json());
    return c.json(await diary.replace(c.req.param("id"), body.revision, body.session, body.aliases, body.bodyMass));
  });
  app.delete("/api/sessions/:id", async (c) => {
    await diary.delete(c.req.param("id"), revision.parse(c.req.query("revision")));
    return c.body(null, 204);
  });
  app.post("/api/recordings", async (c) => c.json(await diary.addRecording(new Uint8Array(await c.req.arrayBuffer())), 201));
  app.post("/api/recordings/:id/draft", async (c) => {
    const { timeZone, current, logId } = Interpret.omit({ said: true }).parse(await c.req.json());
    return c.json(await diary.draftFromRecording(c.req.param("id"), timeZone, current, logId));
  });
  app.post("/api/plans/interpret", async (c) => {
    const { said, timeZone, current, saved } = Interpret.pick({ said: true, timeZone: true }).extend({ current: plan.optional(), saved: z.boolean().default(false) }).parse(await c.req.json());
    return c.json(await diary.interpretPlan(said, timeZone, current, saved));
  });
  app.post("/api/plans/read", async (c) => c.json(await diary.readPlan(z.object({ yaml: z.string().max(1_000_000) }).parse(await c.req.json()).yaml)));
  app.post("/api/plans", async (c) => c.json(await diary.addPlan(z.object({ plan }).parse(await c.req.json()).plan), 201));
  app.put("/api/plans/:id", async (c) => {
    const body = z.object({ plan, revision, message: z.string().trim().min(1).max(500).optional() }).parse(await c.req.json());
    return c.json(await diary.replacePlan(c.req.param("id"), body.revision, body.plan, body.message));
  });
  app.get("/api/plans/:id/versions", async (c) => c.json(await diary.planVersions(c.req.param("id"))));
  app.delete("/api/plans/:id", async (c) => {
    await diary.deletePlan(c.req.param("id"), revision.parse(c.req.query("revision")));
    return c.body(null, 204);
  });
  app.get("/api/measurements", async (c) => c.json(await diary.measurements(limit(100).parse(c.req.query("limit")))));
  app.post("/api/measurements", async (c) => c.json(await diary.addMeasurements(Readings.parse(await c.req.json()).measurements), 201));
  app.delete("/api/measurements/:id", async (c) => {
    await diary.deleteMeasurement(c.req.param("id"));
    return c.body(null, 204);
  });
  app.delete("/api/aliases/:name", async (c) => {
    await diary.deleteAlias(c.req.param("name"));
    return c.body(null, 204);
  });
  app.post("/api/packs", async (c) => {
    const { yaml } = z.object({ yaml: z.string().max(1_000_000) }).parse(await c.req.json());
    return c.json({ id: await diary.addPack(yaml) }, 201);
  });
  app.put("/api/packs/:name", async (c) => {
    await diary.usePack(c.req.param("name"), z.object({ on: z.boolean() }).parse(await c.req.json()).on);
    return c.body(null, 204);
  });
  app.put("/api/height", async (c) => {
    await diary.setHeight(z.object({ height: z.number().nullable() }).parse(await c.req.json()).height);
    return c.body(null, 204);
  });
  app.put("/api/sport-icons", async (c) => {
    const { sport, icon } = z.object({ sport: z.string().min(1).max(200), icon: z.string().regex(/^[a-z0-9-]{1,50}$/).nullable() }).parse(await c.req.json());
    await diary.setSportIcon(sport, icon);
    return c.body(null, 204);
  });
  app.put("/api/views", async (c) => {
    await diary.setViews(z.object({ views: Views }).parse(await c.req.json()).views);
    return c.body(null, 204);
  });
  app.get("/api/export", async (c) => {
    const text = await diary.export();
    c.header("content-type", "text/markdown; charset=utf-8");
    c.header("content-disposition", `attachment; filename="training-diary-${new Date().toISOString().slice(0, 10)}.md"`);
    return c.body(text);
  });
  app.all("/api/*", (c) => c.json({ error: "There is nothing here." }, 404));

  if (options.webRoot) app.use("*", serveStatic({ root: options.webRoot }));

  app.onError((e, c) => {
    if (e instanceof Invalid) return c.json({ error: e.message, problems: e.problems }, 422);
    if (e instanceof UnreadableFile) return c.json({ error: e.message }, 422);
    if (e instanceof z.ZodError) return c.json({ error: z.prettifyError(e) }, 400);
    if (e instanceof SyntaxError) return c.json({ error: "That is not valid JSON." }, 400);
    if (e instanceof Conflict) return c.json({ error: e.message }, 409);
    if (e instanceof NotFound) return c.json({ error: e.message }, 404);
    if (e instanceof NotAvailable) return c.json({ error: e.message }, 501);
    if (e instanceof ServiceError) return c.json({ error: e.message }, 502);
    if ("getResponse" in e) return (e as { getResponse(): Response }).getResponse();
    console.error(e);
    return c.json({ error: "Something went wrong on the server. Its log says what." }, 500);
  });
  return app;
}
