import json
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / ".local" / "beginner"
CASES = json.loads(subprocess.check_output(
    ["node", "beginner/tests/solutions.mjs"], cwd=ROOT, text=True
))
STORAGE_KEY = "beginner-go-local-v1"


def assert_layout(page):
    assert page.evaluate(
        "document.documentElement.scrollWidth <= innerWidth"
    ), "页面发生横向溢出"
    assert page.locator("#board .point").count() == 81
    board = page.locator("#board").bounding_box()
    assert abs(board["width"] - board["height"]) < 2
    assert page.locator("#next").is_visible()


def click_action(page, action):
    if action["type"] == "submit_answer":
        page.get_by_role("button", name=f'{action["answer"]} 口气', exact=True).click()
    else:
        page.locator(f'#board [data-coord="{action["coord"]}"]').click()


def run():
    assert (OUTPUT / "一手一懂.html").exists(), "先运行 npm run build:beginner"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        errors = []
        requests = []
        context = browser.new_context(offline=True, viewport={"width": 1200, "height": 900})
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda request: requests.append(request.url))
        page.goto((OUTPUT / "一手一懂.html").as_uri())
        assert page.locator("#move-notes").is_hidden()
        assert "空交叉点叫作「气」" in page.locator("#guide").inner_text()
        page.locator('#board [data-coord="E5"]').click()
        assert page.locator("#board .mark").count() == 4
        page.get_by_role("button", name="1 口气", exact=True).click()
        assert page.locator("#reset").inner_text() == "再试一次"
        assert "0 / 35" in page.locator("#score").inner_text()
        page.locator("#reset").click()
        assert page.locator("#options button:disabled").count() == 0
        page.screenshot(path=str(OUTPUT / "desktop.png"), full_page=True)
        assert_layout(page)

        for case in CASES:
            assert page.locator("#title").inner_text() == case["title"]
            assert page.locator("#move-notes").is_hidden()
            if case["sequence"]:
                assert "你执黑" in page.locator("#turn").inner_text()
                page.locator('#board [data-coord="J1"]').click()
                assert "暂不判对错" in page.locator("#turn").inner_text()
                assert page.locator("#reset").inner_text() == "重练"
                assert page.locator("#move-notes li").count() == 1
                page.locator("#reset").click()
                assert page.locator("#move-notes").is_hidden()
            for step, action in enumerate(case["actions"]):
                if case["sequence"]:
                    page.locator("#hint").click()
                    assert action["coord"] in page.locator("#feedback").inner_text()
                    assert page.locator(f'#board [data-coord="{action["coord"]}"]').inner_text() == "试"
                click_action(page, action)
                if action["type"] == "play":
                    notes = page.locator("#move-notes li")
                    assert notes.count() == (2 if case["sequence"] else 1)
                    assert all(notes.nth(index).locator("strong").inner_text()
                               and notes.nth(index).locator("span").inner_text()
                               for index in range(notes.count()))
                    if case["index"] == 15 and step == 0:
                        assert "黑棋 D9 · 双" in notes.nth(0).inner_text()
                        assert "白棋 B9" in notes.nth(1).inner_text()
                        assert "F9" not in page.locator("#move-notes").inner_text()
                    if case["index"] == 15 and step == 1:
                        assert page.locator('#board [data-coord="E9"]').get_attribute("data-mark") == "×"
                else:
                    assert page.locator("#move-notes").is_hidden()
                if case["sequence"] and step < len(case["actions"]) - 1:
                    assert "白棋已自动下在" in page.locator("#turn").inner_text()
                    assert f"第 {step + 2} 手黑棋" in page.locator("#turn").inner_text()
            assert page.locator("#feedback").get_attribute("class") == "good", case["title"]
            assert f'{case["index"] + 1} / 35' in page.locator("#score").inner_text()
            if case["index"] == 0:
                page.reload()
                assert "1 / 35" in page.locator("#score").inner_text()
                assert page.locator("#title").inner_text() == case["title"]
            if case["index"] < 34:
                page.locator("#next").click()
        assert page.locator("#next").inner_text() == "从头练"
        page.reload()
        assert "35 / 35" in page.locator("#score").inner_text()
        page.locator("#next").click()
        assert page.locator("#title").inner_text() == CASES[0]["title"]
        assert len(page.evaluate(f"JSON.parse(localStorage.getItem('{STORAGE_KEY}')).done")) == 35
        context.close()

        for width, height, name in [(390, 844, "mobile"), (320, 700, "mobile-small"), (844, 390, "mobile-landscape")]:
            mobile = browser.new_context(
                offline=True, viewport={"width": width, "height": height},
                is_mobile=True, has_touch=True
            )
            mobile_page = mobile.new_page()
            mobile_page.on("pageerror", lambda error: errors.append(str(error)))
            mobile_page.on("request", lambda request: requests.append(request.url))
            mobile_page.goto((OUTPUT / "一手一懂.html").as_uri())
            assert_layout(mobile_page)
            if height > width:
                guide = mobile_page.locator("#guide").bounding_box()
                board = mobile_page.locator("#board").bounding_box()
                assert guide["y"] + guide["height"] <= board["y"], "气的解释必须在棋盘上方"
            mobile_page.get_by_role("button", name="4 双打吃", exact=True).tap()
            assert "你执黑" in mobile_page.locator("#turn").inner_text()
            assert mobile_page.locator("#move-notes").is_hidden()
            mobile_page.locator("#hint").tap()
            assert "D9" in mobile_page.locator("#feedback").inner_text()
            mobile_page.locator('#board [data-coord="D9"]').tap()
            assert mobile_page.locator("#move-notes li").count() == 2
            assert "黑棋 D9 · 双" in mobile_page.locator("#move-notes").inner_text()
            assert "白棋 B9" in mobile_page.locator("#move-notes").inner_text()
            assert mobile_page.locator("#board .circled").count() > 0
            assert mobile_page.locator('#board [data-mark="气"]').count() > 0
            notes_text = mobile_page.locator("#move-notes").inner_text()
            mobile_page.screenshot(path=str(OUTPUT / f"{name}-moves.png"), full_page=True)
            assert_layout(mobile_page)
            mobile_page.locator("#hint").tap()
            assert "F9" in mobile_page.locator("#feedback").inner_text()
            assert mobile_page.locator("#move-notes").inner_text() == notes_text
            mobile_page.screenshot(path=str(OUTPUT / f"{name}.png"), full_page=True)
            mobile_page.set_viewport_size({"width": height, "height": width})
            assert_layout(mobile_page)
            assert "第 2 手黑棋" in mobile_page.locator("#turn").inner_text()
            mobile.close()

        blocked = browser.new_context(offline=True)
        blocked.add_init_script(
            "Object.defineProperty(window, 'localStorage', {get(){throw new Error('blocked')}})"
        )
        blocked_page = blocked.new_page()
        blocked_page.on("pageerror", lambda error: errors.append(str(error)))
        blocked_page.on("request", lambda request: requests.append(request.url))
        blocked_page.goto((OUTPUT / "一手一懂.html").as_uri())
        assert "无法保存进度" in blocked_page.locator("#storage").inner_text()
        click_action(blocked_page, CASES[0]["actions"][0])
        assert "1 / 35" in blocked_page.locator("#score").inner_text()
        blocked.close()
        browser.close()
        assert not errors, errors
        assert all(url.startswith("file:") for url in requests), requests
        print(json.dumps({
            "lessons_completed": len(CASES),
            "desktop_and_mobile": ["1200x900", "390x844", "320x700", "844x390"],
            "external_requests": 0,
            "page_errors": errors,
            "screenshots": str(OUTPUT),
        }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    run()
