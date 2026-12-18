"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/useLoad";
import { Alert, Button, Card, Field, Input, TierBadge } from "@/components/ui";

/** Heart button on a finished job: add or remove the runner from "my favourite runners". */
export function FavouriteToggle({ runnerId, runnerName }: { runnerId: string; runnerName: string }) {
  const { data, reload } = useLoad(() => api.favourites());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isFav = !!data?.favourites.some((f) => f.runnerId === runnerId);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      if (isFav) await api.removeFavourite(runnerId);
      else await api.addFavourite(runnerId);
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {error && <Alert kind="error">{error}</Alert>}
      <Button variant={isFav ? "secondary" : "primary"} full busy={busy} onClick={toggle} aria-pressed={isFav}>
        {isFav ? "♥ Favourite runner (tap to remove)" : `♡ Add ${runnerName.split(" ")[0]} to favourites`}
      </Button>
    </div>
  );
}

export function FavouritesCard() {
  const { data, reload } = useLoad(() => api.favourites());
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Favourite runners</h2>
      {data?.favourites.length === 0 && <p className="text-sm text-zinc-500">After a completed errand, tap the heart on the job to save the runner here.</p>}
      {data?.favourites.map((f) => (
        <div key={f.runnerId} className="flex items-center justify-between gap-2">
          <div>
            <p className="font-medium">{f.name}</p>
            <TierBadge tier={f.tier} />
          </div>
          <Button variant="ghost" className="min-h-11" onClick={async () => { await api.removeFavourite(f.runnerId); await reload(); }}>
            Remove
          </Button>
        </div>
      ))}
    </Card>
  );
}

/** A household circle groups family members. (Sharing errands between them comes later.) */
export function CirclesCard({ myId }: { myId: string }) {
  const { data, reload } = useLoad(() => api.circles());
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [relation, setRelation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const circles = data?.circles ?? [];
  const owned = circles.find((c) => c.ownerId === myId);

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Household circle</h2>
      {error && <Alert kind="error">{error}</Alert>}
      {circles.map((c) => (
        <div key={c.id} className="space-y-1 rounded-xl bg-zinc-50 p-3">
          <p className="font-semibold">{c.name}</p>
          {c.members.map((m) => (
            <div key={m.userId} className="flex items-center justify-between gap-2 text-sm">
              <span>{m.name} {m.relation && <span className="text-zinc-500">({m.relation})</span>}</span>
              {m.userId !== c.ownerId && (c.ownerId === myId || m.userId === myId) && (
                <button type="button" className="min-h-11 px-2 text-sm font-semibold text-red-600" onClick={() => run(() => api.removeCircleMember(c.id, m.userId))}>
                  {m.userId === myId ? "Leave" : "Remove"}
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
      {owned ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.addCircleMember(owned.id, { phone, relation: relation || undefined });
              setPhone("");
              setRelation("");
            });
          }}
        >
          <Field label="Add a family member" hint="They must already have a Dazu customer account">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Their phone, 0712 345 678" required />
          </Field>
          <Input value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="Relation (e.g. brother)" />
          <Button type="submit" full variant="secondary" busy={busy}>Add to circle</Button>
        </form>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.createCircle(name);
              setName("");
            });
          }}
        >
          <Field label="Create a circle for your household">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kamau family" required minLength={2} />
          </Field>
          <Button type="submit" full variant="secondary" busy={busy}>Create circle</Button>
        </form>
      )}
    </Card>
  );
}
