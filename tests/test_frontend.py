def test_frontend_revalidates_cached_assets(client):
    api, _, _ = client
    for path in ("/", "/static/app.css", "/static/app.js", "/static/telemetry.js",
                 "/static/comparison.js", "/static/lap-analysis.js", "/static/tyre-strategy.js",
                 "/static/replay.js", "/static/replay-map.js", "/static/replay-events.js", "/static/championship.js",
                 "/static/availability-timeline.js", "/static/replay-fia-markers.js", "/static/apex-logo.png",
                 "/static/championship-progression.js", "/static/settings.js", "/static/theme.js"):
        response = api.get(path)
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "no-cache"
        if path != "/":
            assert api.get(path, headers={"If-None-Match": response.headers["ETag"]}).status_code == 304


def test_dashboard_pins_chart_js_with_subresource_integrity(client):
    api, _, _ = client
    html = api.get("/").text
    assert 'src="https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.min.js"' in html
    assert 'integrity="sha384-b0GXujLkk9eYYSmcSfoyZbfyElGAQnDyY0skCHSG6w3JgTMFnz11ggrTAr7seu9f"' in html
    assert 'crossorigin="anonymous"' in html


def test_large_frontend_and_api_responses_support_gzip(client):
    api, _, _ = client
    for path in ("/static/app.js", "/api/v1/sessions/42/overview"):
        plain = api.get(path, headers={"Accept-Encoding": "identity"})
        compressed = api.get(path, headers={"Accept-Encoding": "gzip"})
        assert compressed.headers["Content-Encoding"] == "gzip"
        assert "accept-encoding" in compressed.headers["Vary"].lower()
        assert int(compressed.headers["Content-Length"]) < len(plain.content)
        assert compressed.content == plain.content
