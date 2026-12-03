Feature: A replica in storage the person owns
  ADR-016 (slice 2): the person may attach a replica -- a copy of the
  document as a visible file in storage they already own -- and the app
  syncs working copy and replica on open, after every save and when the
  browser comes back online. Sync never discards an entry; a provider that
  cannot be reached and a session that has expired never block a save.
  Every scenario runs against each replica kind the app offers (Google
  Drive since slice 2, Dropbox since slice 3), with the provider's network
  stood in for by an in-memory fake that honours locate-or-create, read and
  write of one file; no scenario is specific to a provider.

  Background:
    Given the tracker is running with an empty record
    And today is Tuesday 21 July 2026

  @driving_port @contract-shape:pure-function @US-020
  Scenario: The permission is explained before he grants it
    When he opens the settings
    Then he is told which permission the provider will ask for
    And that it reaches only files this app created
    And where the replica file will live

  @driving_port @contract-shape:bounded-change @US-019 @US-021
  Scenario: Attaching the replica writes the record as a visible file
    Given he has already logged 82.4 kg for today
    When he attaches the replica from the settings
    Then the settings say the replica is attached
    And the provider holds one file named "weight-tracker.json" carrying today's entry of 82.4 kg
    And the settings say the last sync succeeded
    And the entry screen says the record lives in this browser and in the replica

  @driving_port @contract-shape:pure-function @US-037
  Scenario: With no replica attached the page never speaks to a provider
    When he opens the entry screen and the settings
    Then no request goes to any provider origin

  @driving_port @contract-shape:bounded-change @US-022 @US-023
  Scenario: Sync on open brings the record from the replica
    Given the replica already holds 82.6 kg on 19 July 2026 from another device
    And he has attached the replica
    When he opens the entry screen
    Then 19 July 2026 holds exactly one entry of 82.6 kg
    And the recent list shows "Sun 19 Jul — 82.6 kg"

  @driving_port @contract-shape:bounded-change @US-022
  Scenario: Sync after a save puts the entry in the replica
    Given he has attached the replica
    When he logs 82.4 kg for today
    Then the replica file carries today's entry of 82.4 kg

  @driving_port @contract-shape:unbounded-preservation @US-023
  Scenario: Two devices converge on one record
    Given his phone and his laptop are both attached to the same replica
    And his phone logged 82.4 kg for today
    And his laptop logged 82.6 kg on 19 July 2026
    When both devices open the entry screen again
    Then both show today at 82.4 kg and 19 July 2026 at 82.6 kg

  @driving_port @contract-shape:bounded-change @US-024
  Scenario: The later save wins across devices
    Given his phone and his laptop are both attached to the same replica
    And his phone logged 82.4 kg for today in the morning
    And his laptop logged 82.1 kg for today in the evening
    When the phone opens the entry screen again
    Then today holds exactly one entry of 82.1 kg

  @driving_port @contract-shape:unbounded-preservation @US-025
  Scenario: A replica write that was lost heals itself at the next sync
    Given his phone and his laptop are both attached to the same replica
    And the phone's write of today's 82.4 kg to the replica was lost
    And his laptop logged 82.6 kg on 19 July 2026
    When the phone opens the entry screen again
    Then the replica file carries both entries
    And the phone shows both entries

  @driving_port @contract-shape:unbounded-preservation @US-025 @US-026
  Scenario: A save during a sync in flight is never lost
    Given he has attached the replica
    And the replica holds 82.6 kg on 19 July 2026 from another device
    And the provider is slow to answer the read that the sync on open makes
    When he logs 82.4 kg for today while that read is still pending
    And the provider answers
    Then the replica file carries both entries
    And today holds exactly one entry of 82.4 kg
    And 19 July 2026 holds exactly one entry of 82.6 kg
    And the recent list shows both entries

  @driving_port @contract-shape:bounded-change @US-022 @US-023
  Scenario: Sync on open reaches the History page
    Given his phone and his laptop are both attached to the same replica
    And his phone logged 82.4 kg for today
    When the laptop opens its history
    Then the complete record shows "Tue 21 Jul — 82.4 kg"

  @driving_port @contract-shape:unbounded-preservation @US-028 @US-011
  Scenario: An offline save lands in the working copy and syncs later
    Given he has attached the replica
    And the browser is offline
    When he logs 82.4 kg for today
    Then the save is confirmed
    And the settings say the provider could not be reached
    When the browser comes back online
    Then the replica file carries today's entry of 82.4 kg
    And the settings say the last sync succeeded

  @driving_port @contract-shape:unbounded-preservation @US-030
  Scenario: A replica file deleted by hand is recreated from the working copy
    Given he has attached the replica
    And he has already logged 82.4 kg for today
    And he deleted the replica file by hand
    When he opens the entry screen again
    Then the provider holds one file named "weight-tracker.json" carrying today's entry of 82.4 kg

  @driving_port @error @contract-shape:unbounded-preservation @US-028
  Scenario: An unreachable provider never blocks a save
    Given he has attached the replica
    And the provider cannot be reached
    When he logs 82.4 kg for today
    Then the save is confirmed
    And today holds exactly one entry of 82.4 kg
    And the settings say the provider could not be reached

  @driving_port @contract-shape:unbounded-preservation @US-029
  Scenario: A new morning renews the session without asking
    Given he has attached the replica
    And the provider session has expired
    And the provider renews a session when asked without a prompt
    When he opens the entry screen again
    Then the settings say the last sync succeeded
    And he was not asked to sign in

  @driving_port @error @contract-shape:unbounded-preservation @US-029
  Scenario: An expired session asks him to sign in again without losing the entry
    Given he has attached the replica
    And the provider session has expired
    When he logs 82.4 kg for today
    Then the save is confirmed
    And the settings ask him to sign in again
    When he signs in again from the settings
    Then the replica file carries today's entry of 82.4 kg
    And the settings say the last sync succeeded

  @driving_port @error @contract-shape:unbounded-preservation
  Scenario: A replica file that is not a document is left alone
    Given he has attached the replica
    And he has already logged 82.4 kg for today
    And the replica file was overwritten by hand with something that is not a document
    When he opens the entry screen again
    Then the replica file is untouched
    And today holds exactly one entry of 82.4 kg
    And the settings say the replica file could not be read

  @driving_port @contract-shape:bounded-change @US-031
  Scenario: Detaching stops the app touching his storage and keeps the working copy
    Given he has attached the replica
    And he has already logged 82.4 kg for today
    When he detaches the replica from the settings
    And he logs 82.6 kg on 19 July 2026
    Then today holds exactly one entry of 82.4 kg
    And 19 July 2026 holds exactly one entry of 82.6 kg
    And the replica file does not carry 19 July 2026
    And no request goes to any provider origin after the detach
