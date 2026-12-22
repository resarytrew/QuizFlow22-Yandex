import type { Quiz, QuizSession } from '../types';

export type SegmentKey = 'all' | 'completed' | 'abandoned' | 'leads' | 'longSessions' | 'withPath';

export const getSessionLeadFields = (session: QuizSession) => {
  const fields: Record<string, string> = {};
  const variables = session.variables || {};

  Object.entries(variables).forEach(([key, value]) => {
    if (typeof value !== 'number' && typeof value !== 'string') return;
    if (!String(value).trim() || ['Guest', 'Гость'].includes(String(value))) return;
    const normalizedKey = key.toLowerCase();
    const isLeadLike =
      /name|имя|email|mail|почт|phone|тел|contact|контакт|company|компан|budget|бюджет|service|услуг|product|продукт/.test(
        normalizedKey,
      );
    if (isLeadLike) fields[key] = String(value);
  });

  if (session.participant_name && session.participant_name !== 'Guest' && session.participant_name !== 'Гость') {
    fields.name = session.participant_name;
  }
  if (session.participant_email) fields.email = session.participant_email;

  return fields;
};

export const hasLeadData = (session: QuizSession) => Object.keys(getSessionLeadFields(session)).length > 0;

const getSessionLastNode = (session: QuizSession) => {
  const path = session.path_data || [];
  return path.length > 0 ? path[path.length - 1] : null;
};

export const getSessionFinalTitle = (session: QuizSession) => {
  if (session.status !== 'completed') return 'Без финала';
  if (session.final_node_title?.trim()) {
    return session.final_node_title;
  }
  const lastNode = getSessionLastNode(session);
  return lastNode?.nodeType === 'resultNode' && lastNode.nodeLabel ? lastNode.nodeLabel : 'Без финала';
};

export const getSegmentLabel = (key: SegmentKey) => {
  const labels: Record<SegmentKey, string> = {
    all: 'Все прохождения',
    completed: 'Завершили',
    abandoned: 'Покинули',
    leads: 'Оставили контакты',
    longSessions: 'Долгие сессии',
    withPath: 'Есть маршрут',
  };
  return labels[key];
};

export const sessionMatchesSegment = (session: QuizSession, segment: SegmentKey) => {
  switch (segment) {
    case 'completed':
      return session.status === 'completed';
    case 'abandoned':
      return session.status === 'abandoned';
    case 'leads':
      return hasLeadData(session);
    case 'longSessions':
      return (session.time_spent_seconds || 0) >= 180;
    case 'withPath':
      return (session.path_data || []).length > 0;
    default:
      return true;
  }
};

export const buildAnalyticsModel = (sessions: QuizSession[], quizNodes: Quiz['quiz_data']['nodes'], quizEdges: Quiz['quiz_data']['edges']) => {
  const withPath = sessions.filter(session => session.path_data?.length);
  const nodeMap = new Map<string, {
    id: string;
    label: string;
    type: string;
    reached: number;
    exits: number;
    elapsedMs: number;
    timedVisits: number;
  }>();
  const edgeMap = new Map<string, {
    id: string;
    source: string;
    target: string;
    label: string;
    count: number;
  }>();
  const orderedNodeIds = new Map<string, number>();
  const transitions = new Map<string, string | null>();
  for (const edge of quizEdges) {
    const key = JSON.stringify([edge.source, edge.target]);
    // Old paths lack edgeId. Do not assign the first answer when more
    // than one choice leads to the same destination.
    transitions.set(key, transitions.has(key) ? null : edge.id);
  }

  quizNodes.forEach((node) => {
    nodeMap.set(node.id, {
      id: node.id,
      label: node.data?.label || node.data?.title || node.id,
      type: node.type || 'node',
      reached: 0,
      exits: 0,
      elapsedMs: 0, timedVisits: 0,
    });
  });

  quizEdges.forEach((edge) => {
    edgeMap.set(edge.id, {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: typeof edge.label === 'string' ? edge.label :
        typeof edge.data?.label === 'string' ? edge.data.label : edge.sourceHandle ?? '',
      count: 0,
    });
  });

  withPath.forEach((session) => {
    const path = session.path_data || [];
    const reachedInSession = new Set<string>();

    path.forEach((event, index) => {
      if (!event?.nodeId) return;
      if (!nodeMap.has(event.nodeId)) {
        nodeMap.set(event.nodeId, {
          id: event.nodeId,
          label: event.nodeLabel || event.nodeId,
          type: event.nodeType || 'node',
          reached: 0,
          exits: 0,
          elapsedMs: 0, timedVisits: 0,
        });
      }
      if (!orderedNodeIds.has(event.nodeId)) orderedNodeIds.set(event.nodeId, orderedNodeIds.size);
      reachedInSession.add(event.nodeId);

      const next = path[index + 1];
      if (next?.timestamp && event.timestamp) {
        const elapsed = Date.parse(next.timestamp) - Date.parse(event.timestamp);
        if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= 604800000) {
          const stat = nodeMap.get(event.nodeId)!;
          stat.elapsedMs += elapsed;
          stat.timedVisits += 1;
        }
      }

      if (next?.nodeId) {
        const pair = JSON.stringify([event.nodeId, next.nodeId]);
        const recorded = event.edgeId ? edgeMap.get(event.edgeId) : undefined;
        const knownEdgeId = event.edgeId
          ? recorded?.source === event.nodeId && recorded.target === next.nodeId ? event.edgeId : null
          : transitions.get(pair);
        const edgeId = knownEdgeId || 'unattributed:' + pair;
        if (!edgeMap.has(edgeId)) {
          edgeMap.set(edgeId, {
            id: edgeId,
            source: event.nodeId,
            target: next.nodeId,
            label: 'Без данных о выборе',
            count: 0,
          });
        }
        edgeMap.get(edgeId)!.count += 1;
      }
    });

    reachedInSession.forEach((nodeId) => {
      const stat = nodeMap.get(nodeId);
      if (stat) stat.reached += 1;
    });

    const last = getSessionLastNode(session);
    if (last && session.status === 'abandoned') {
      const stat = nodeMap.get(last.nodeId);
      if (stat) stat.exits += 1;
    }
  });

  const flowNodes = Array.from(nodeMap.values())
    .sort((a, b) => {
      const ai = orderedNodeIds.get(a.id) ?? -1;
      const bi = orderedNodeIds.get(b.id) ?? -1;
      if (ai === -1 && bi === -1) return b.reached - a.reached;
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });

  const funnel = flowNodes
    .filter((node) => node.reached > 0)
    .map((node) => ({
      ...node,
      reachRate: Math.round((node.reached / withPath.length) * 100),
      exitRate: node.reached > 0 ? Math.round((node.exits / node.reached) * 100) : 0,
      avgSeconds: node.timedVisits ? Math.round(node.elapsedMs / node.timedVisits / 1000) : null,
    }));

  const edges = Array.from(edgeMap.values())
    .filter((edge) => edge.count > 0)
    .sort((a, b) => b.count - a.count);

  return { funnel, nodes: flowNodes, edges, pathCount: withPath.length,
    transitionCount: edges.reduce((sum, edge) => sum + edge.count, 0) };
};
