[Home](../../README.md) / [Integration requirements](../requirements/integrations.md)

# Connect Codex and Claude Code

Draft M1 guide. These examples illustrate client syntax. The Crossclause server has yet to be built. Replace the .example domain with your installation address.

1. Check HTTPS connectivity from the client machine. Create a read-only connection for one test project in organisation settings. Check where the client sends retrieved text. Approve [data processing](../requirements/operations.md#ops-008) before using a cloud client.
2. Choose a client. Syntax follows [OpenAI documentation](https://developers.openai.com/learn/docs-mcp) and [Claude Code documentation](https://code.claude.com/docs/en/mcp).

```sh
codex mcp add crossclause --url https://contracts.example/mcp
codex mcp list
```

```sh
claude mcp add --transport http crossclause https://contracts.example/mcp
claude mcp list
```

3. Complete OAuth in the client. Verify the domain, organisation and permissions on the consent screen. Keep tokens out of the repository.
4. Use synthetic data. Ask the client to find payment deadlines in Pilot, quote the passages with revisions and links, and explain what starts each period without making edits. Compare against the application.
5. Revoke the grant on the server and repeat the query. Verify denial and the audit record. Remove the local entry with `codex mcp remove crossclause` or `claude mcp remove crossclause` as appropriate.

For drafting, configure a separate [tool set](../requirements/integrations.md#api-011). Check operations, a test edit on a copy and the log. Proposal access alone does not permit direct writes.

For another chat, check remote MCP and OAuth support, connectivity from its environment and privacy settings. CLI configuration does not automatically connect chats. Diagnose failures using TLS, address, permissions, protocol compatibility and requestId.
