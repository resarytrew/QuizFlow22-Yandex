import React from 'react';
import type { Node } from 'reactflow';
import type { Answer, MultipleChoiceNodeData, NodeData } from '../../types';
import { createId } from '../../utils/createId';
import { choiceErrors } from '../../utils/quizAnswers';
import { useChoiceOutputs } from '../QuizEditor/hooks/useChoiceOutputs';
import { SettingsSection, Input, Textarea, HelperText, UrlInput } from './ui/NodeFields';
import { NumericInput } from './ui/NumericInput';

type UpdateNodeData = (id: string, data: Partial<NodeData>) => void;

export const MultipleChoiceSettings = React.memo(({ node, update }: { node: Node<MultipleChoiceNodeData>, update: UpdateNodeData }) => {
    const { id, data } = node;
    const { question = '' } = data;
    const answers: Answer[] = data.answers ?? [];
    const correctOptions: string[] = data.correctOptions ?? [];

    const correctCount = correctOptions.length;
    const totalAnswers = answers.length;

    const updateAnswer = (index: number, patch: Partial<Answer>) => {
        const newAnswers = [...answers];
        newAnswers[index] = { ...newAnswers[index], ...patch };
        update(id, { answers: newAnswers });
    };

    const handleAnswerChange = (index: number, text: string) => {
        updateAnswer(index, { text });
    };

    const addAnswer = () => {
        const newAnswer: Answer = { id: createId('opt'), text: `Вариант ${answers.length + 1}` };
        update(id, { answers: [...answers, newAnswer] });
    };

    const removeAnswer = (index: number) => {
        const answerIdToRemove = answers[index].id;
        const newAnswers = answers.filter((_, i) => i !== index);
        const newCorrectOptions = correctOptions.filter(optId => optId !== answerIdToRemove);
        update(id, { answers: newAnswers, correctOptions: newCorrectOptions });
    };

    const toggleCorrect = (answerId: string) => {
        const newCorrectOptions = correctOptions.includes(answerId)
            ? correctOptions.filter(id => id !== answerId)
            : [...correctOptions, answerId];
        update(id, { correctOptions: newCorrectOptions });
    };

    const outputsPreview = useChoiceOutputs(id, data);
    const errors = choiceErrors({ ...data }, answers);

    return (
        <div className="space-y-6">
            {/* Содержимое вопроса */}
            <SettingsSection title="Содержимое вопроса">
                <Input
                    label="Заголовок"
                    value={data.title || ''}
                    onChange={e => update(id, { title: e.target.value })}
                    placeholder="Необязательно"
                />
                <Textarea
                    label="Текст вопроса"
                    value={question}
                    onChange={e => update(id, { question: e.target.value })}
                    rows={4}
                    placeholder="Введите вопрос..."
                />
                <UrlInput
                    label="URL изображения"
                    value={data.imageUrl || ''}
                    onChange={e => update(id, { imageUrl: e.target.value })}
                    placeholder="https://example.com/image.png"
                />
                <UrlInput
                    label="Видеофайл из медиатеки"
                    value={data.videoUrl || ''}
                    onChange={e => update(id, { videoUrl: e.target.value })}
                    placeholder="https://.../video.mp4"
                />
            </SettingsSection>

            {/* Варианты ответа */}
            <SettingsSection title="Варианты ответа">
                <HelperText>
                    Отметьте правильные варианты. Полный балл даёт только точный набор. Если выбрать все верные варианты и добавить лишний, сработает выход «Неверно».
                </HelperText>

                <div className="space-y-2">
                    {answers.map((ans, index) => (
                        <div
                            key={ans.id}
                            className={`p-3 rounded-lg border transition-colors ${
                                correctOptions.includes(ans.id)
                                    ? 'bg-green-50 border-green-200'
                                    : 'bg-slate-50 border-slate-200'
                            }`}
                        >
                            <div className="flex items-center gap-2">
                                {/* Чекбокс */}
                                <button
                                    onClick={() => toggleCorrect(ans.id)}
                                    aria-pressed={correctOptions.includes(ans.id)}
                                    aria-label={`Верный вариант ${index + 1}`}
                                    className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${
                                        correctOptions.includes(ans.id)
                                            ? 'bg-green-500 border-green-500 text-white'
                                            : 'bg-white border-gray-300 hover:border-green-400'
                                    }`}
                                    title={correctOptions.includes(ans.id) ? 'Убрать из правильных' : 'Отметить как правильный'}
                                >
                                    {correctOptions.includes(ans.id) && (
                                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                        </svg>
                                    )}
                                </button>

                                {/* Текст ответа */}
                                <input
                                    id={`multiple-choice-answer-text-${id}-${ans.id}`}
                                    name={`multiple-choice-answer-text-${id}-${ans.id}`}
                                    type="text"
                                    value={ans.text}
                                    onChange={(e) => handleAnswerChange(index, e.target.value)}
                                    className="flex-grow bg-white border border-slate-200 rounded-lg py-2 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/30 focus:border-purple-400"
                                    aria-label={`Вариант ${index + 1}`}
                                    placeholder="Текст варианта..."
                                />

                                {/* Кнопка удаления */}
                                <button
                                    onClick={() => removeAnswer(index)}
                                    className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                                    title="Удалить вариант"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                                    </svg>
                                </button>
                            </div>
                            <div className="mt-3">
                                <UrlInput
                                    label="Изображение варианта"
                                    value={ans.imageUrl || ''}
                                    onChange={(e) => updateAnswer(index, { imageUrl: e.target.value })}
                                    placeholder="URL или выберите из медиатеки"
                                />
                            </div>
                        </div>
                    ))}
                </div>

                {/* Кнопка добавления */}
                <button
                    onClick={addAnswer}
                    className="w-full py-2.5 bg-purple-50 text-purple-700 font-medium rounded-lg hover:bg-purple-100 border border-purple-200 border-dashed flex items-center justify-center gap-2 transition-colors"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="12" y1="5" x2="12" y2="19"/>
                        <line x1="5" y1="12" x2="19" y2="12"/>
                    </svg>
                    Добавить вариант
                </button>
            </SettingsSection>

            <SettingsSection title="Ограничения выбора">
                <NumericInput label="Минимум вариантов" optional min={0} max={totalAnswers}
                    value={data.minSelections} onCommit={value => update(id, { minSelections: value })} />
                <NumericInput label="Максимум вариантов" optional min={1} max={totalAnswers}
                    value={data.maxSelections} onCommit={value => update(id, { maxSelections: value })} />
                <HelperText>Оставьте поля пустыми, чтобы разрешить любое количество вариантов.</HelperText>
                {errors.map(message => <p key={message} role="alert" className="text-sm text-red-700">{message}</p>)}
            </SettingsSection>

            {/* Информация о выходах */}
            {correctCount > 0 && (
                <SettingsSection title="Выходы узла">
                    <div className="bg-gradient-to-br from-purple-50 to-indigo-50 p-4 rounded-xl border border-purple-100">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs text-purple-600 font-medium">
                                Правильных ответов:
                            </span>
                            <span className="text-sm font-bold text-purple-700 bg-white px-2 py-0.5 rounded-full shadow-sm">
                                {correctCount} из {totalAnswers}
                            </span>
                        </div>

                        {/* Визуализация шкалы */}
                        <div className="mb-3">
                            <div className="h-2 bg-gradient-to-r from-green-400 via-amber-400 to-red-400 rounded-full relative">
                                {outputsPreview.map((output, index) => {
                                    const position = outputsPreview.length === 1
                                        ? 50
                                        : (index / (outputsPreview.length - 1)) * 100;
                                    return (
                                        <div
                                            key={output.id}
                                            className="absolute top-1/2 w-2.5 h-2.5 rounded-full border-2 border-white shadow"
                                            style={{
                                                left: `${position}%`,
                                                transform: 'translate(-50%, -50%)',
                                                backgroundColor: output.color
                                            }}
                                            title={output.fullLabel}
                                        />
                                    );
                                })}
                            </div>
                        </div>

                        {/* Список выходов */}
                        <div className="flex flex-wrap gap-1.5">
                            {outputsPreview.map((output) => (
                                <div
                                    key={output.id}
                                    className="text-[11px] px-2.5 py-1 rounded-full font-medium border"
                                    style={{
                                        backgroundColor: output.color + '15',
                                        borderColor: output.color + '40',
                                        color: output.color
                                    }}
                                >
                                    {output.fullLabel}
                                </div>
                            ))}
                        </div>

                        <div className="text-[10px] text-purple-500 mt-3 flex items-start gap-1.5">
                            <span className="text-purple-400">💡</span>
                            <span>Подключите к каждому выходу узел "Очки" для начисления баллов</span>
                        </div>
                    </div>
                </SettingsSection>
            )}

            {/* Предупреждение если нет правильных */}
            {correctCount === 0 && answers.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-start gap-2">
                    <span className="text-amber-500 text-lg">⚠️</span>
                    <div className="text-xs text-amber-700">
                        <strong>Не выбраны правильные ответы.</strong>
                        <br />
                        В опросе без оценки все участники пойдут по выходу «Далее».
                    </div>
                </div>
            )}


            {/* Кнопка */}
            <SettingsSection title="Кнопка">
                <Input
                    label="Текст кнопки"
                    value={data.buttonText || ''}
                    onChange={e => update(id, { buttonText: e.target.value })}
                    placeholder="По умолчанию: Подтвердить"
                />
            </SettingsSection>

        </div>
    );
});
