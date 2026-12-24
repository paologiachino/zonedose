using OrchardCore.Modules.Manifest;

[assembly: Module(
    Name = "Zonedose Routes",
    Author = "Zonedose",
    Website = "https://github.com/paologiachino/zonedose",
    Version = "0.1.0",
    Description = "Planned routes: each user's own, imported from the GPX file they exported from the planner.",
    Dependencies =
    [
        "Zonedose.Accounts",
        "Zonedose.Garmin",
    ]
)]
