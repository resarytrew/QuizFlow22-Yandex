
import defaultTemplate from './default.ts';
import ww2Template from './ww2.ts';
import economicTemplate from './economic.ts';
import yandexTemplate from './yandex.ts';
import armyTemplate from './army.ts';
import scienceTemplate from './science.ts';
import mathTemplate from './math.ts';
import historyTemplate from './history.ts';
import newyearTemplate from './newyear.ts';
import screenQuizTemplate from './screenQuiz.ts';
import { catalog, templateKey, type TemplateKey } from './catalog';

// Synchronous registry for scripts and integrations that build HTML in memory.
export const templates = {
  default: { ...catalog.default, template: defaultTemplate },
  ww2: { ...catalog.ww2, template: ww2Template },
  economic: { ...catalog.economic, template: economicTemplate },
  yandex: { ...catalog.yandex, template: yandexTemplate },
  army: { ...catalog.army, template: armyTemplate },
  science: { ...catalog.science, template: scienceTemplate },
  math: { ...catalog.math, template: mathTemplate },
  history: { ...catalog.history, template: historyTemplate },
  newyear: { ...catalog.newyear, template: newyearTemplate },
  screenQuiz: { ...catalog.screenQuiz, template: screenQuizTemplate },
} satisfies Record<TemplateKey, { template: string; engine: string; name: string; load: () => Promise<unknown> }>;

export const getTemplateById = (id?: string) => templates[templateKey(id)].template;
