const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");

test("the app starts without provider credentials and rejects generation", async () => {
    delete process.env.GEMINI_API_KEY;
    const { app } = require("../src/index");
    const server = app.listen(0, "127.0.0.1");
    try {
        await once(server, "listening");
        const origin = "http://127.0.0.1:" + server.address().port;
        const health = await fetch(origin);
        assert.equal(health.status, 200);
        await health.json();

        const response = await fetch(origin + "/diagram/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userPrompt: "Example diagram" }),
        });
        assert.equal(response.status, 410);
        assert.equal((await response.json()).error, "Legacy diagram generation has been retired.");
        assert.equal(require.cache[require.resolve("../src/services/diagram.service")], undefined);
    } finally {
        server.close();
    }
});
