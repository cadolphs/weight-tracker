# Carried over as contract text under ADR-016 (static app, no server). The
# passphrase steps and scenarios are retired: with no public URL holding one
# person's record the device lock screen is the gate. "Restart" reads as a
# reload of the page; HTTP-boundary scenarios now read at the page boundary.

Feature: The day frame belongs to the phone
  Regression (fix-device-day-reads): after 6 p.m. at home the UTC day has
  already rolled over, and every read surface framed "today" from the server
  clock -- the yesterday anchor slipped onto this morning's entry and the 1W
  windows dropped their oldest day. A5 (the device-local calendar day is
  canonical) extends from writes to reads: the phone declares its day, the
  server validates and bounds the claim. Oracle discipline: every expected
  day below derives from the phone's day, never from the server clock.

  Background:
    Given the tracker is running with an empty record
    And today is Tuesday 21 July 2026

  @regression @driving_port @US-006 @contract-shape:pure-function
  Scenario: An evening at home is still today
    Given he logged 82.6 kg on 20 July 2026
    And he has already logged 81.9 kg for today
    And the UTC day has rolled over to 22 July 2026 while his phone is still in 21 July 2026
    When he opens the entry screen
    Then the yesterday anchor names 20 July 2026's 82.6 kg

  @regression @driving_port @US-002 @contract-shape:pure-function
  Scenario: The raw week does not lose a day at dusk
    Given his record holds an entry for every day from 15 July 2026 to 21 July 2026
    And the UTC day has rolled over to 22 July 2026 while his phone is still in 21 July 2026
    When he opens his history at "1W" as his phone frames the day
    Then his history spans 15 July 2026 to 21 July 2026

  @regression @driving_port @US-004 @contract-shape:pure-function
  Scenario: The trend week does not lose a day at dusk
    Given his record holds an entry for every day from 8 July 2026 to 21 July 2026
    And the UTC day has rolled over to 22 July 2026 while his phone is still in 21 July 2026
    When he opens the trend at "1W" as his phone frames the day
    Then the trend line spans exactly 15 July 2026 to 21 July 2026

  # RETIRED under ADR-016: A garbled day is turned away politely

  # A parseable claim beyond server UTC +/- MAX_DEVICE_SKEW_DAYS is clamped to
  # the nearest bound (reads stay forgiving where saves stay strict): the year
  # 2030 clamps to 22 July (server day + 1), framing the raw week as 16..22 July.
  # RETIRED under ADR-016: A phone claiming a far-future day is reined in to the skew bound

  # ...and 1970 clamps to 20 July (server day - 1), framing the week as 14..20 July.
  # RETIRED under ADR-016: A phone claiming a long-gone day is reined in to the skew bound
