// SPDX-License-Identifier: AGPL-3.0-only
import { CompletedDeletionHistory, type DeletionHistoryPageProps } from "../../completed-deletion-history"

export default function HistoryPage(props: DeletionHistoryPageProps) {
  return <CompletedDeletionHistory {...props} resource="discussions" />
}
