using OrchardCore.Modules.Manifest;

[assembly: Module(
    Name = "Zonedose Places",
    Author = "Zonedose",
    Website = "https://github.com/paologiachino/zonedose",
    Version = "0.1.0",
    Description = "Points of interest: each user's own, private or shared with the other users, and a copy of the places of OpenStreetMap.",
    Dependencies =
    [
        "Zonedose.Accounts",
        "Zonedose.Garmin",
    ]
)]
