using OrchardCore.Modules.Manifest;

[assembly: Module(
    Name = "Zonedose Garmin",
    Author = "Zonedose",
    Website = "https://github.com/paologiachino/zonedose",
    Version = "0.1.0",
    Description = "Garmin Connect Personal API: each user's personal API key, stored encrypted (decision 0003).",
    Dependencies =
    [
        "Zonedose.Accounts",
    ]
)]
