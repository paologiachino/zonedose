namespace Zonedose.Accounts.Services;

/// <summary>The account was deleted: nothing more may be stored for it (see <see cref="AccountLock"/>).</summary>
public sealed class AccountDeletedException() : Exception("The account was deleted");
