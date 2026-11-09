// Never let a developer's real credentials or mode leak into the suite.
for (const key of ['ANTHROPIC_ADMIN_KEY', 'AUTH_MODE', 'ANTHROPIC_ADMIN_TOOL_TIERS', 'CONDUIT_S2S_SECRET']) delete process.env[key];
