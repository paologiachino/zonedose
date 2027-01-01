using OrchardCore.Modules.Manifest;

[assembly: Module(
    Name = "Zonedose Attachments",
    Author = "Zonedose",
    Website = "https://github.com/paologiachino/zonedose",
    Version = "0.1.0",
    Description = "Photos and references to Instagram posts on each user's own activities and points of interest.",
    Dependencies =
    [
        "Zonedose.Accounts",
        "Zonedose.Garmin",
        "Zonedose.Places",
    ]
)]
