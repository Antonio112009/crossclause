// SPDX-License-Identifier: AGPL-3.0-only
import { ProjectLibrary, type LibraryProps } from "../project-library"

export default function ProjectFoldersPage(props: LibraryProps) {
  return <ProjectLibrary {...props} inFolder />
}
