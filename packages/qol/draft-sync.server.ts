import {
  allow, and, constant, contribute, deny, eq, type FacetHost, method, nullable, obj, PersonId, type PiRoamPrincipal,
  queries, query, SessionId, str, uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, PersonsRemoved, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { EMPTY, MyDraft, SavedDraft } from "./draft-sync.ts";
import { qolPlugin } from "./plugin.ts";

const Key = { person: PersonId, session: SessionId, conversation: ConversationKey };

const Drafts = qolPlugin.table("drafts", {
  version: 1,
  columns: { ...Key, conversation: str<ConversationKey>(), rev: str(), text: str() },
  key: ["person", "session", "conversation"],
  indexes: { by_session: ["session", "person", "conversation"] },
});

/** Every person's drafts. Server code of this plugin only: `MyDraft` names the person. */
export const DraftStore = qolPlugin.local("draftstore", {
  version: 1,
  params: {},
  members: {
    drafts: queries(SavedDraft, { one: obj(Key) }),
    save: method(obj({ ...Key, over: str(), text: str() }), nullable(str())),
    forgetSession: method(obj({ session: SessionId })),
    forgetPerson: method(obj({ person: PersonId })),
  },
});

const NONE = { rev: "", text: EMPTY };

export function serveDrafts(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(DraftStore, (_params, self) => {
    const rows = self.table(Drafts);
    return {
      drafts: self.queries(rows, { reads: ["rev", "text"], map: ({ rev, text }) => ({ rev, text }) }, {
        one: ({ person, session, conversation }) => query(Drafts).where((row) =>
          and(eq(row.person, person), eq(row.session, session), eq(row.conversation, conversation))),
      }),
      save: ({ over, text, ...key }, ctx) => self.tx(async (tx) => {
        const row = await tx.get(rows, key);
        if ((row?.rev ?? "") !== over) return null;
        // An emptied draft keeps its row: its revision tells a device that comes back later that it was sent.
        const rev = uuidv7();
        tx.put(rows, { ...key, rev, text });
        return rev;
      }, ctx),
      forgetSession: ({ session }, ctx) => self.tx(async (tx) => {
        tx.deleteWhere(rows, (row) => eq(row.session, session));
        return null;
      }, ctx),
      forgetPerson: ({ person }, ctx) => self.tx(async (tx) => {
        tx.deleteWhere(rows, (row) => eq(row.person, person));
        return null;
      }, ctx),
    };
  });

  host.serve(MyDraft, ({ session, conversation }, principal, _admitted, self) => {
    // `admit` lets in people only.
    const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
    const store = self.get(DraftStore, {});
    const row = self.liveQuery(store.drafts.one, { person, session, conversation }, { first: 1 });
    return {
      saved: self.derive([row], ([{ rows }]) => rows[0] ?? NONE),
      save: async ({ over, text }, ctx) => {
        const rev = await store.save({ person, session, conversation, over, text }, ctx);
        // A save under way while the session was deleted must not bring its row back.
        const found = await (await ctx.get(Things, {})).archivedOf({ workspaces: [session] }, ctx);
        if (found.length === 0) await store.forgetSession({ session }, ctx);
        return rev;
      },
    };
  }, {
    admit: ({ session }, principal, self) => {
      if (principal.kind !== "person") return constant(deny("qol: only a person has drafts"));
      const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
      return self.derive([answer], ([given]) => given === null ? deny("qol: no access to this session") : allow({}));
    },
    untraced: true,
  });

  contribute(host, qolPlugin.id("forget-drafts"), (self) => {
    const store = self.get(DraftStore, {});
    self.contribute(SessionRemoved, async (session, ctx) => void (await store.forgetSession({ session }, ctx)));
    self.contribute(PersonsRemoved, async (persons, ctx) => {
      for (const person of persons) await store.forgetPerson({ person }, ctx);
    });
  });
}
