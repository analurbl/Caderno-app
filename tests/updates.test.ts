import { beforeEach, describe, expect, it } from "vitest";
import { useStore } from "../src/store";
import type { StudyUpdate } from "../src/lib/updates";

const base = {
  kind: "kit" as const,
  id: "k",
  title: "Plano",
  notebooks: [{ id: "n", name: "Caderno" }],
  subjects: [{ id: "s", notebookId: "n", name: "SUS" }],
  topics: [{ id: "t1", subjectId: "s", name: "Lei 8.080", notes: "Nota antiga" }],
  plan: [{ id: "p1", date: "2026-11-25", start: "07:30", end: "09:00", title: "Lei 8.080", kind: "estudo" as const, subjectId: "s", topicId: "t1" }],
};

const u1: StudyUpdate = {
  id: "u1",
  createdAt: "2026-11-25T15:00:00Z",
  title: "Quarta, 25/11",
  summary: "Lei 8.080: 8/10",
  topicPatches: [{ topicId: "t1", status: "revisar", appendNotes: "Questões: 8/10." }],
  topics: [{ id: "t2", subjectId: "s", name: "Lei 8.142" }, { id: "tx", subjectId: "nao-existe", name: "Órfão" }],
  sessions: [{ id: "x1", date: "2026-11-25", time: "07:30", minutes: 90, subjectId: "s", topicId: "t1" }],
  planDone: ["p1"],
  errors: [
    {
      id: "e1",
      subjectId: "s",
      banca: "Instituto Avalia",
      choice: "A",
      question: { assunto: "Lei 8.080", enunciado: "Q?", alternativas: [{ letra: "A", texto: "a" }, { letra: "B", texto: "b" }], correta: "B", resposta_esperada: "", explicacao: "Porque B.", comentarios_alternativas: [], dica: "", dificuldade: "intermediaria", base: "conhecimento_geral", incerteza: "" },
    },
  ],
};

describe("canal de atualizações", () => {
  beforeEach(() => {
    useStore.getState().deleteAllData();
    useStore.getState().applyKit(base);
  });

  it("aplica uma vez: anotações, status, assuntos, sessões, cronograma e erros", () => {
    expect(useStore.getState().applyUpdates([u1])).toBe(1);
    expect(useStore.getState().applyUpdates([u1])).toBe(0);
    const s = useStore.getState();
    const t1 = s.topics.find((t) => t.id === "t1")!;
    expect(t1.status).toBe("revisar");
    expect(t1.notes.startsWith("Nota antiga")).toBe(true);
    expect(t1.notes).toContain("Questões: 8/10.");
    expect(t1.notes.match(/Questões: 8\/10/g)).toHaveLength(1);
    expect(s.topics.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(s.sessions[0]).toMatchObject({ id: "x1", notebookId: "n" });
    expect(s.plan[0].done).toBe(true);
    expect(s.errors[0]).toMatchObject({ id: "e1", notebookId: "n", choice: "A", status: "pendente" });
    expect(s.errors[0].question.id).toBe("e1");
    expect(s.updateLog[0]).toMatchObject({ id: "u1", title: "Quarta, 25/11" });
    useStore.getState().applyUpdates([{ id: "u3", createdAt: "2026-11-26T15:00:00Z", title: "A", sessions: [{ id: "g", date: "2026-11-26", time: "07:30", minutes: 60, notebookId: "n" }] }, { id: "u4", createdAt: "2026-11-27T15:00:00Z", title: "B" }]);
    expect(useStore.getState().updateLog[0].id).toBe("u4");
    expect(useStore.getState().sessions.find((x) => x.id === "g")?.notebookId).toBe("n");
  });
});

describe("questões fora do app e substituição de blocos", () => {
  beforeEach(() => {
    useStore.getState().deleteAllData();
    useStore.getState().applyKit({
      ...base,
      plan: [
        ...base.plan,
        { id: "old", date: "2026-12-14", start: "09:10", end: "10:40", title: "Antigo", kind: "estudo" as const, subjectId: "s" },
        { id: "feito", date: "2026-12-15", start: "09:10", end: "10:40", title: "Já feito", kind: "estudo" as const, subjectId: "s" },
      ],
    });
    useStore.getState().setPlanDone("feito", true);
  });

  it("guarda o bloco antigo e só esconde; não substitui bloco feito; conta questões fora do app", async () => {
    const { blocksOn } = await import("../src/lib/plan");
    const { goalProgress } = await import("../src/lib/stats");
    useStore.getState().applyUpdates([
      {
        id: "u2",
        createdAt: "2026-12-10T20:00:00Z",
        title: "10/12",
        plan: [
          { id: "new", date: "2026-12-14", period: "tarde", title: "Novo", kind: "estudo", subjectId: "s" },
          { id: "new2", date: "2026-12-15", period: "tarde", title: "Novo 2", kind: "estudo", subjectId: "s" },
        ],
        planReplace: [
          { id: "old", by: "new" },
          { id: "feito", by: "new2" },
          { id: "x", by: "nao-existe" },
        ],
        questionLogs: [
          { id: "q1", date: "2026-12-10", label: "TEC", total: 10, correct: 8, subjectId: "s" },
          { id: "bad", date: "2026-12-10", label: "inválido", total: 5, correct: 9 },
        ],
      },
    ]);
    const s = useStore.getState();
    expect(s.plan.find((p) => p.id === "old")).toMatchObject({ replacedBy: "new" });
    expect(blocksOn(s.plan, "2026-12-14").map((p) => p.id)).toEqual(["new"]);
    expect(s.plan.find((p) => p.id === "feito")?.replacedBy).toBeUndefined();
    expect(s.questionLogs.map((l) => l.id)).toEqual(["q1"]);
    const g = { id: "g", type: "weekly_questions" as const, target: 100, days: [], paused: false, createdAt: 0, history: [] };
    expect(goalProgress(g, [], [], new Date(2026, 11, 10, 12).getTime(), s.questionLogs).done).toBe(10);
  });
});
