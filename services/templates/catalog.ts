// This module contains no HTML. The browser imports only the selected template.
export const catalog = {
  default: { name: 'По умолчанию', engine: 'shared', load: () => import('./default') },
  ww2: { name: 'Великая Отечественная война', engine: 'shared', load: () => import('./ww2') },
  economic: { name: 'Экономическая симуляция', engine: 'shared', load: () => import('./economic') },
  yandex: { name: 'Яндекс Учебник', engine: 'shared', load: () => import('./yandex') },
  army: { name: 'Офицеры России', engine: 'custom', load: () => import('./army') },
  science: { name: 'Виртуальная лаборатория', engine: 'custom', load: () => import('./science') },
  math: { name: 'Математический (Math OS)', engine: 'custom', load: () => import('./math') },
  history: { name: 'Исторический (Иван IV)', engine: 'custom', load: () => import('./history') },
  newyear: { name: 'Новогодний (Операция НГ)', engine: 'custom', load: () => import('./newyear') },
  screenQuiz: { name: 'Экранная викторина', engine: 'presentation', load: () => import('./screenQuiz') },
 } as const;

export type TemplateKey = keyof typeof catalog;

export function templateKey(id?: string): TemplateKey {
  return id && Object.hasOwn(catalog, id) ? id as TemplateKey : 'default';
}
