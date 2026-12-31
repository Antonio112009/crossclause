// SPDX-License-Identifier: AGPL-3.0-only
export const planFactLimit = 8

export const planMemoryMessages = {
  "en-GB": {
    select: "Select up to {limit} company facts. This check runs locally. Statements and sources stay out of chat and model requests.",
    count: "{selected} of {limit} selected",
    summary: "Company facts checked · {checked}. Follow up · {attention}.",
    label: "Fact {index} · v{version} · {kind}",
    clauses: "Possible matches · {numbers}",
    none: "No matching wording found. Check related terms manually.",
    links: "Linked tests · {count}",
    outdated: "Review outdated test inputs · {count}",
    conditional: "Confirm the premise before relying on this wording.",
    note: "Numbers follow the order in which you selected the facts. Matching words give leads only. Check obligations and exceptions in context. Linked tests were not rerun.",
  },
  ru: {
    select: "Выберите до {limit} фактов о компании. Проверка выполняется локально. Текст фактов и источники не попадут в чат и запросы к модели.",
    count: "Выбрано {selected} из {limit}",
    summary: "Проверено фактов о компании · {checked}. Требуют внимания · {attention}.",
    label: "Факт {index} · версия {version} · {kind}",
    clauses: "Возможные совпадения в пунктах · {numbers}",
    none: "Совпадений нет. Проверьте связанные условия вручную.",
    links: "Связанные тесты · {count}",
    outdated: "Проверьте устаревшие данные тестов · {count}",
    conditional: "Уточните исходный факт, прежде чем полагаться на это условие.",
    note: "Факты пронумерованы по порядку выбора. Совпадения слов дают лишь подсказки. Сверьте обязательства и исключения в контексте. Связанные тесты повторно не запускались.",
  },
}
