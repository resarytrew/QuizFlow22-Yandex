import { describe, it, expect } from "vitest";
import type { Node } from "reactflow";
import type { NodeData } from "../types";
import { copyFragment, pasteFragment } from "./editorFragment";
import { validateEditorGraph } from "./editorValidation";
import { useCanvasStore } from "../store/useCanvasStore";
const node = (
  id: string,
  type: string,
  data: Record<string, unknown> = {},
): Node<NodeData> => ({ id, type, position: { x: 0, y: 0 }, data });
describe("editor graph operations", () => {
  it("copies connections, effects and group references and undoes insertion in one step", () => {
    const nodes = [
      node("group", "groupNode"),
      node("q", "questionNode", {
        parentId: "group",
        question: "Q",
        answers: [{ id: "answer", text: "Yes" }],
      }),
      node("r", "resultNode", { parentId: "group" }),
    ];
    const edges = [
      {
        id: "e",
        source: "q",
        target: "r",
        sourceHandle: "answer",
        data: { effects: [{ variableName: "points", op: "add", value: 2 }] },
      },
    ];
    const fragment = pasteFragment(copyFragment(nodes, edges, ["group"]));
    expect(fragment.nodes).toHaveLength(3);
    expect(fragment.edges).toHaveLength(1);
    expect(fragment.nodes[1].data.parentId).toBe(fragment.nodes[0].id);
    expect(fragment.edges[0].source).toBe(fragment.nodes[1].id);
    expect(fragment.edges[0].data).toEqual(edges[0].data);
    useCanvasStore.getState().reset();
    useCanvasStore.setState({
      nodes,
      edges,
      history: { past: [], future: [] },
    });
    useCanvasStore
      .getState()
      .applyGraph([...nodes, ...fragment.nodes], [...edges, ...fragment.edges]);
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().nodes).toEqual(nodes);
    expect(useCanvasStore.getState().edges).toEqual(edges);
  });
  it("finds disconnected results, empty answers and ambiguous branches", () => {
    const nodes = [
      node("s", "startNode"),
      node("q", "questionNode", {
        question: "",
        answers: [{ id: "a", text: "" }],
      }),
      node("r", "resultNode"),
    ];
    const issues = validateEditorGraph(nodes, [
      { id: "1", source: "s", target: "q" },
      { id: "2", source: "s", target: "q" },
    ]);
    expect(issues.some((x) => x.message.includes("нельзя добраться"))).toBe(
      true,
    );
    expect(issues.some((x) => x.message.includes("несколько блоков"))).toBe(
      true,
    );
    expect(
      issues.some((x) => x.nodeId === "q" && x.message.includes("текст")),
    ).toBe(true);
  });
  it("accepts a complete branched scenario", () => {
    const nodes = [
      node("s", "startNode"),
      node("q", "questionNode", {
        question: "Q",
        answers: [
          { id: "a", text: "Yes" },
          { id: "b", text: "No" },
        ],
      }),
      node("r", "resultNode"),
    ];
    expect(
      validateEditorGraph(nodes, [
        { id: "1", source: "s", target: "q" },
        { id: "2", source: "q", sourceHandle: "a", target: "r" },
        { id: "3", source: "q", sourceHandle: "b", target: "r" },
      ]),
    ).toEqual([]);
  });
});

describe('answer validation', () => {
  const data = {question:'Выберите ответы', answers:[{id:'a',text:'А'},{id:'b',text:'Б'},{id:'c',text:'В'}],
    correctOptions:['a','b'], minSelections:1, maxSelections:2};
  function check(handles:string[], fields:Record<string,unknown> = {}) {
    return validateEditorGraph([
      node('s','startNode'), node('q','multipleChoiceNode',{...data,...fields}), node('r','resultNode'),
    ], [
      {id:'s',source:'s',target:'q'},
      ...handles.map(handle => ({id:handle,source:'q',sourceHandle:handle,target:'r'})),
    ]);
  }
  it('accepts counted, binary and mixed links based on the reachable selection counts', () => {
    expect(check(['correct-0','correct-1','correct-2'])).toEqual([]);
    expect(check(['incorrect','correct'])).toEqual([]);
    expect(check(['incorrect','correct-2'])).toEqual([]);
    expect(check(['correct-1','correct-2'],{minSelections:2})).toEqual([]);
    expect(check(['next'],{correctOptions:[]})).toEqual([]);
    expect(check(['correct','correct-0']).some(issue => issue.message.includes('Верных ответов: 1'))).toBe(true);
  });
  it.each([
    {answers:[null]}, {answers:{}}, {answers:[{id:5,text:false}]}, {correctOptions:['missing']},
    {correctOptions:['a','a']}, {minSelections:3}, {maxSelections:1}, {minSelections:'bad'},
  ])('reports malformed data without crashing the dialog %j', fields => {
    expect(check(['default'],fields).some(issue => issue.severity === 'error' && issue.nodeId === 'q')).toBe(true);
  });
});

it('requires the incorrect route for a full set with extra answers even when a zero-hit selection is impossible', () => {
  const errors = validateEditorGraph([
    node('s','startNode'),
    node('q','multipleChoiceNode',{question:'Вопрос',answers:[{id:'a',text:'А'},{id:'b',text:'Б'},{id:'c',text:'В'}],
      correctOptions:['a','b'],minSelections:2,maxSelections:3}),
    node('r','resultNode'),
  ], [
    {id:'s',source:'s',target:'q'},
    {id:'1',source:'q',target:'r',sourceHandle:'correct-1'},
    {id:'2',source:'q',target:'r',sourceHandle:'correct-2'},
  ]);
  expect(errors.some(e => e.severity === 'error' && e.message.includes('Неверный ответ'))).toBe(true);
});
