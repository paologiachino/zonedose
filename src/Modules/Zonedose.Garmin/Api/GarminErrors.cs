namespace Zonedose.Garmin.Api;

/// <summary>Garmin refused the key: wrong, expired or revoked.</summary>
public sealed class GarminKeyRejectedException(string message) : Exception(message);

/// <summary>Garmin did not answer, or answered with an error or something unreadable.</summary>
public sealed class GarminUnavailableException(string message, Exception? inner = null) : Exception(message, inner);
