F1_ARTICLES = "https://www.formula1.com/en/latest/article/"

# Verified by Formula 1's race reports. Meeting keys identify the weekend even
# when the title was decided in its sprint, before the Grand Prix.
TITLE_MILESTONES = {
    2023: {
        "drivers": (1221, 1, "Sprint", "verstappen-secures-third-f1-world-title-as-piastri-takes-sprint-victory-in.4d0SLopnXU9W8uzefnJmu3"),
        "constructors": (1220, "Red Bull Racing", "Race", "verstappen-dominates-for-japanese-gp-victory-as-red-bull-secure-back-to-back.6nJ1rDkiGByJw6nypqVPO6"),
    },
    2024: {
        "drivers": (1250, 1, "Race", "verstappen-clinches-fourth-drivers-title-with-fifth-place-finish-at-las-vegas-gp.3TZdhZEthj8sADUPU8p6Ni"),
        "constructors": (1252, "McLaren", "Race", "norris-sails-to-victory-ahead-of-sainz-and-leclerc-in-abu-dhabi-as-mclaren.52fogZq77Kgmdt75WN8kGM"),
    },
    2025: {
        "drivers": (1276, 4, "Race", "norris-secures-maiden-f1-title-in-abu-dhabi-with-podium-finish-behind.EMJtmvRA0uzmzUC4MZgmw"),
        "constructors": (1270, "McLaren", "Race", "russell-storms-to-victory-in-singapore-as-mclaren-seal-teams-championship.7cMITGtnc9fdxEaukmGVvI"),
    },
    2026: {
        "drivers": (1298, 12, "Race", "2026-formula-1-mexico-city-grand-prix-kimi-antonelli-crowned-youngest-ever-f1-champion-as-verstappen-wins-eventful-mexico-city-grand-prix.xpMMeef0KmRURs9IDs3LH"),
        "constructors": (1299, "Mercedes", "Race", "rivals-congratulate-mercedes-on-2026-constructors-championship-after-sao-paulo-gp.5mQ3BkVs5HLP8LE8PduoWY"),
    },
}


def title_milestones(year):
    return {
        standings: {
            "meeting_key": meeting_key,
            "winner": winner,
            "session_name": session_name,
            "source_url": F1_ARTICLES + article,
        }
        for standings, (meeting_key, winner, session_name, article) in TITLE_MILESTONES.get(year, {}).items()
    }
