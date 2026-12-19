"use client";
import { useState } from "react";
import { locales } from "../lib/copy";
import { tools } from "../lib/catalog.mjs";
type Send = (data: FormData) => Promise<void>;
function Form({
  name,
  send,
  children,
  label = "Save",
}: {
  name: string;
  send: Send;
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        send(new FormData(e.currentTarget));
      }}
    >
      <input type="hidden" name="key" value={name} />
      {children}
      <button className="primary">{label}</button>
    </form>
  );
}
export function Ops({ d, send }: { d: any; send: Send }) {
  const [tab, change] = useState("Overview");
  const owner = d.role === "owner",
    edit = owner || d.role === "editor";
  const items = [
    "Overview",
    "Jobs",
    "Providers",
    ...(edit ? ["Content", "Languages"] : []),
    ...(owner ? ["Members", "Team", "Inbox", "Settings"] : []),
  ];
  const total = d.jobs.reduce((n: number, j: any) => n + j._count, 0);
  const stored =
    d.storage +
    d.jobs.reduce((n: number, j: any) => n + (j._sum.bytes || 0), 0);
  const stats = [
    ["Sessions", d.visitors],
    ["Retained requests", total],
    ["Served files", d.downloads._count],
    ["Served MiB", ((d.downloads._sum.bytes || 0) / 1048576).toFixed(2)],
    ["Active", d.queue.active],
    ["Waiting", d.queue.waiting],
    ["Storage MiB", (stored / 1048576).toFixed(2)],
    ["Worker", d.worker ? "Online" : "Offline"],
  ];
  return (
    <>
      <div className="tabs">
        {items.map((x) => (
          <button
            className={x === tab ? "active" : ""}
            onClick={() => change(x)}
            key={x}
          >
            {x}
          </button>
        ))}
      </div>
      {tab === "Overview" && (
        <>
          <div className="gridcards">
            {stats.map(([label, v]) => (
              <div className="card" key={label}>
                <small>{label}</small>
                <h2>{v}</h2>
              </div>
            ))}
          </div>
          <p>
            Server · {d.system.cpu} cores ·{" "}
            {Math.round(d.system.free / 1048576)} MiB free · {d.system.uptime}s
            uptime
          </p>
          {d.jobs.map((j: any) => (
            <div className="logline" key={j.platform + j.status}>
              {j.platform} / {j.status}
              <strong>{j._count}</strong>
            </div>
          ))}
        </>
      )}
      {tab === "Jobs" &&
        d.recent.map((j: any) => (
          <div className="logline" key={j.id}>
            <div>
              {j.tool} · {j.platform}
              <br />
              <small>
                {j.id} · {new Date(j.created).toLocaleString()}
              </small>
              <p>{j.error}</p>
            </div>
            {j.status}
          </div>
        ))}
      {tab === "Providers" &&
        d.providers.map((p: any) => (
          <div className="logline" key={p.id}>
            {p.name}
            <small>{new Date(p.checked).toLocaleString()}</small>
            {p.state}
          </div>
        ))}
      {tab === "Team" && (
        <>
          <Form name="invite" send={send} label="Generate key">
            <select name="value">
              <option>viewer</option>
              <option>editor</option>
            </select>
          </Form>
          {d.admins.map((a: any) => (
            <Form key={a.id} name="revoke" send={send} label="Revoke key">
              <input type="hidden" name="value" value={a.id} />
              {a.role.name} · {a.id}
            </Form>
          ))}
        </>
      )}
      {tab === "Members" && (
        <>
          <Form name="member" send={send} label="Issue or rotate member key">
            <input
              type="email"
              name="value"
              required
              placeholder="Member email"
            />
          </Form>
          {d.users.map((u: any) => (
            <details key={u.id}>
              <summary>
                {u.email} · {u.subscriptions[0]?.plan || "free"} ·{" "}
                {u.blocked ? "Blocked" : "Active"}
              </summary>
              <Form
                name="block"
                send={send}
                label={u.blocked ? "Unblock" : "Block"}
              >
                <input type="hidden" name="slug" value={u.id} />
                <input
                  type="hidden"
                  name="value"
                  value={u.blocked ? "off" : "on"}
                />
              </Form>
              <Form name="plan" send={send}>
                <input type="hidden" name="slug" value={u.id} />
                <label>
                  Plan
                  <select name="value">
                    {["free", "premium", "bulk", "api"].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Credits
                  <input
                    type="number"
                    required
                    min="0"
                    max="999999"
                    defaultValue={u.subscriptions[0]?.credits || 0}
                    name="credits"
                  />
                </label>
              </Form>
            </details>
          ))}
        </>
      )}
      {tab === "Settings" && (
        <>
          {Object.entries(d.config).map(([k, v]) => (
            <div className="logline" key={k}>
              {k}
              <span>{String(v)}</span>
            </div>
          ))}
          {["maintenance", "direct", "sponsor"].map((k) => (
            <Form name={k} send={send} key={k}>
              <label>
                {k === "sponsor"
                  ? "Footer sponsor text (empty hides placement)"
                  : k}
                {k === "sponsor" ? (
                  <input
                    name="value"
                    maxLength={140}
                    defaultValue={
                      d.settings.find((s: any) => s.key === k)?.value
                    }
                  />
                ) : (
                  <select
                    name="value"
                    defaultValue={
                      d.settings.find((s: any) => s.key === k)?.value ||
                      (k === "direct" ? (d.direct ? "on" : "off") : "off")
                    }
                  >
                    <option>on</option>
                    <option>off</option>
                  </select>
                )}
              </label>
            </Form>
          ))}
        </>
      )}
      {tab === "Languages" && (
        <Form name="language" send={send}>
          <label>
            Language menu
            <select name="slug">
              {Object.keys(locales)
                .slice(1)
                .map((l) => (
                  <option key={l} value={l}>
                    {locales[l][0]}{" "}
                    {d.languages.some((x: any) => x.code === l && !x.enabled)
                      ? "· hidden"
                      : ""}
                  </option>
                ))}
            </select>
          </label>
          <select name="value">
            <option>on</option>
            <option>off</option>
          </select>
        </Form>
      )}
      {tab === "Inbox" &&
        ["reports", "copyright"].map((k) => (
          <div key={k}>
            <h3>{k}</h3>
            {d[k].map((r: any) => (
              <Form key={r.id} name={k} send={send} label="Close">
                <input type="hidden" name="value" value={r.id} />
                <p>{r.message}</p>
              </Form>
            ))}
          </div>
        ))}
      {tab === "Content" && (
        <>
          <h3>English tool metadata</h3>
          <Form name="seo" send={send}>
            <select name="slug">
              {Object.keys(tools).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <input name="title" placeholder="Title" required maxLength={100} />
            <textarea
              name="body"
              placeholder="Description"
              required
              maxLength={250}
            />
          </Form>
          {d.seo.map((s: any) => (
            <p key={s.slug}>
              {s.slug} · {s.title} · {s.description}
            </p>
          ))}
          <h3>Library</h3>
          <Form name="post" send={send}>
            <input
              name="slug"
              required
              placeholder="blog-example or page-example"
            />
            <input name="title" required placeholder="Title" />
            <textarea name="body" required placeholder="Plain text" />
            <label>
              Publish
              <input type="checkbox" name="publish" />
            </label>
          </Form>
          {d.posts.map((p: any) => (
            <details key={p.id}>
              <summary>
                {p.title} · {p.published ? "Published" : "Draft"}
              </summary>
              <Form name="post" send={send}>
                <input name="slug" readOnly value={p.slug} />
                <input name="title" defaultValue={p.title} />
                <textarea name="body" defaultValue={p.body} />
                <label>
                  Publish
                  <input
                    type="checkbox"
                    name="publish"
                    defaultChecked={p.published}
                  />
                </label>
              </Form>
            </details>
          ))}
        </>
      )}
    </>
  );
}
