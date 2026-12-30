// SPDX-License-Identifier: AGPL-3.0-only
import { scenarioIds, type ScenarioId, type ScenarioRole } from "./scenarios.ts"

type Entry = {
  title: string
  question: string
  supplier: [expected: string, risk: string]
  client: [expected: string, risk: string]
}

const english: Record<ScenarioId, Entry> = {
  materials: {
    title: "The client supplies materials late",
    question: "Does delivery depend on material or access supplied by the client?",
    supplier: ["Allow extra delivery time for a client delay.", "The supplier could miss a fixed deadline while waiting for the client."],
    client: ["Limit any extension to the delay actually caused by missing inputs.", "A minor delay could give the supplier an open-ended extension."],
  },
  silence: {
    title: "The client stays silent after delivery",
    question: "Does the client review or accept deliverables?",
    supplier: ["Set a review period and say when silence counts as acceptance.", "The client could defer acceptance and block invoicing."],
    client: ["Require express acceptance or preserve time to raise objections.", "Silence could count as approval before defects are discovered."],
  },
  staff: {
    title: "Key staff become unavailable",
    question: "Does performance rely on named people or key staff?",
    supplier: ["Allow a suitable replacement for unavailable staff.", "The absence of a named specialist could stop delivery."],
    client: ["Require approval of replacements or equivalent qualifications.", "A key specialist could be replaced without oversight."],
  },
  outage: {
    title: "An external API goes offline",
    question: "Does the service depend on an external API or third-party service?",
    supplier: ["Limit responsibility for third-party outages outside the supplier’s control.", "Service obligations could continue through a provider outage."],
    client: ["Retain service commitments or remedies during an external outage.", "A third-party failure could leave the client without a remedy."],
  },
  pricing: {
    title: "A provider increases API prices",
    question: "Could external service costs change during this contract?",
    supplier: ["Allow documented increases in external costs to be passed on.", "The supplier may have to absorb unexpected increases."],
    client: ["Cap fee increases or require written approval before a price change.", "A third-party price rise could increase fees without agreement."],
  },
  source: {
    title: "The client requests source code",
    question: "Will the supplier develop or adapt software?",
    supplier: ["Reserve ownership of source code and define handover conditions.", "The client may demand reusable components as part of delivery."],
    client: ["Require source code delivery or an explicit right to the code.", "The client may lack the code needed to maintain the software."],
  },
  unpaid: {
    title: "The client uses unpaid work",
    question: "Can the client receive work before paying in full?",
    supplier: ["Require payment by a clear deadline and restrict use before payment.", "The client could use the work without paying on time."],
    client: ["Preserve agreed use rights before final payment and allow time to pay.", "The client could lose the right to use delivered work during a payment dispute."],
  },
  termination: {
    title: "The engagement ends early",
    question: "Can either party terminate before completion?",
    supplier: ["Require payment for completed work on termination.", "The supplier may be left with completed but unpaid work."],
    client: ["Preserve refunds for undelivered work or limit exit charges.", "The client could owe fees for work never delivered."],
  },
  partial: {
    title: "Only part of the work is delivered",
    question: "Can work be delivered or accepted in parts?",
    supplier: ["Allow payment for partial performance or completed milestones.", "Payment for usable work could be withheld until every stage is complete."],
    client: ["Tie partial payments to accepted work or completed milestones.", "The client could pay for incomplete or unusable work."],
  },
  insolvency: {
    title: "The client becomes insolvent",
    question: "Could the supplier still be performing or awaiting payment if the client becomes insolvent?",
    supplier: ["Identify suspension or payment safeguards and check any limits on their use.", "Services might continue while payment remains uncertain. Check applicable restrictions separately."],
    client: ["Identify continuity terms and limits on suspension in insolvency.", "A disruption during insolvency could interrupt essential services. Check applicable restrictions separately."],
  },
}

const russian: Record<ScenarioId, Entry> = {
  materials: {
    title: "Клиент задерживает материалы",
    question: "Срок сдачи зависит от материалов или доступа со стороны клиента?",
    supplier: ["Предусмотреть перенос срока из-за задержки клиента.", "Исполнитель может нарушить срок, пока ждёт материалы."],
    client: ["Ограничить перенос фактической задержкой из-за нехватки материалов.", "Небольшая задержка может дать исполнителю возможность отложить сдачу на неопределённый срок."],
  },
  silence: {
    title: "Клиент молчит после сдачи работы",
    question: "Клиент проверяет или принимает результат работы?",
    supplier: ["Задать срок проверки и указать, когда молчание означает приёмку.", "Клиент может отложить приёмку и задержать выставление счёта."],
    client: ["Требовать явную приёмку или дать время на возражения.", "Молчание могут принять за согласие до обнаружения дефектов."],
  },
  staff: {
    title: "Ключевой специалист недоступен",
    question: "Для выполнения работы нужны определённые специалисты?",
    supplier: ["Разрешить замену недоступного специалиста.", "Отсутствие конкретного сотрудника может остановить работу."],
    client: ["Согласовывать замену или требовать равноценную квалификацию.", "Ключевого специалиста могут заменить без согласования."],
  },
  outage: {
    title: "Внешний API недоступен",
    question: "Услуга зависит от внешнего API или стороннего сервиса?",
    supplier: ["Ограничить ответственность за независящие от исполнителя сбои.", "Обязательства по доступности могут сохраниться во время сбоя провайдера."],
    client: ["Сохранить обязательства по обслуживанию или компенсацию на случай сбоя.", "При сбое провайдера клиент может остаться без компенсации."],
  },
  pricing: {
    title: "Провайдер повышает цену API",
    question: "Может ли измениться стоимость сторонних услуг за срок договора?",
    supplier: ["Разрешить перенос подтверждённого роста внешних расходов на клиента.", "Исполнителю может потребоваться оплатить разницу."],
    client: ["Ограничить повышение цены или потребовать письменного согласия.", "Расходы могут вырасти без согласования с клиентом."],
  },
  source: {
    title: "Клиент запрашивает исходный код",
    question: "Исполнитель разрабатывает или изменяет программу?",
    supplier: ["Сохранить права на исходный код и определить условия передачи.", "Клиент может потребовать передать компоненты, используемые в других проектах."],
    client: ["Предусмотреть передачу исходного кода или право его получить.", "Без кода клиенту может быть сложно поддерживать программу."],
  },
  unpaid: {
    title: "Клиент использует неоплаченную работу",
    question: "Клиент может получить результат до полной оплаты?",
    supplier: ["Установить срок оплаты и ограничить использование до расчёта.", "Клиент может пользоваться результатом и затягивать оплату."],
    client: ["Сохранить право использования до окончательного расчёта и время на оплату.", "Во время спора об оплате клиент может потерять право использовать результат."],
  },
  termination: {
    title: "Договор расторгнут досрочно",
    question: "Можно ли расторгнуть договор до завершения работ?",
    supplier: ["Предусмотреть оплату выполненной работы при расторжении.", "Выполненная работа может остаться без оплаты."],
    client: ["Вернуть аванс за невыполненную работу или ограничить расходы при расторжении.", "Клиенту могут выставить счёт за невыполненную работу."],
  },
  partial: {
    title: "Работа выполнена частично",
    question: "Можно ли сдавать или принимать работу по частям?",
    supplier: ["Предусмотреть оплату за часть работы или завершённые этапы.", "Оплату готовой части могут задержать до завершения всех этапов."],
    client: ["Привязать частичную оплату к принятым результатам или выполненным этапам.", "Клиент может заплатить за непригодную часть результата."],
  },
  insolvency: {
    title: "Клиент неплатёжеспособен",
    question: "Может ли клиент стать неплатёжеспособным в ходе работ или до расчёта?",
    supplier: ["Найти условия приостановки работ или защиты оплаты и проверить ограничения.", "Работы могут продолжаться без гарантии оплаты. Отдельно проверьте применимые ограничения."],
    client: ["Проверить непрерывность услуг и ограничения на приостановку.", "Перерыв может затронуть критичные услуги. Отдельно проверьте применимые ограничения."],
  },
}

export function scenarioCatalogue(locale: string, role: ScenarioRole) {
  const library = locale === "ru" ? russian : english
  return scenarioIds.map(id => {
    const { title, question, [role]: [expected, risk] } = library[id]
    return { id, title, question, expected, risk }
  })
}

export function searchScenarios(locale: string, role: ScenarioRole, query: string) {
  const value = query.toLowerCase().trim()
  const words = value.startsWith('"') && value.endsWith('"') ? [value.slice(1, -1).trim()] : value.split(/\s+/u)
  return scenarioCatalogue(locale, role).filter(({ id, title, question, expected, risk }) => {
    const text = [id, title, question, expected, risk].join(" ").toLowerCase()
    return words.every(word => text.includes(word))
  })
}
