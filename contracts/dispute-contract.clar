;; Agricultural Dispute Resolution Contract
;; Handles buyer-seller dispute resolution

;; Constants
(define-constant CONTRACT-OWNER tx-sender)
(define-constant ERR-NOT-AUTHORIZED (err u400))
(define-constant ERR-DISPUTE-NOT-FOUND (err u401))
(define-constant ERR-ARBITRATOR-NOT-FOUND (err u402))
(define-constant ERR-INVALID-STATUS (err u403))
(define-constant ERR-ALREADY-EXISTS (err u404))
(define-constant ERR-INVALID-INPUT (err u405))
(define-constant ERR-DISPUTE-CLOSED (err u406))
(define-constant ERR-INSUFFICIENT-STAKE (err u407))

;; Data Variables
(define-data-var next-dispute-id uint u1)
(define-data-var next-arbitrator-id uint u1)
(define-data-var next-evidence-id uint u1)
(define-data-var arbitration-fee uint u1000000) ;; 1 STX in microSTX

;; Data Maps
(define-map arbitrators
  { arbitrator-id: uint }
  {
    address: principal,
    name: (string-ascii 50),
    specialization: (string-ascii 100),
    cases-resolved: uint,
    success-rate: uint,
    active: bool,
    stake-amount: uint,
    registration-block: uint
  }
)

(define-map arbitrator-by-address
  { address: principal }
  { arbitrator-id: uint }
)

(define-map disputes
  { dispute-id: uint }
  {
    complainant: principal,
    respondent: principal,
    batch-identifier: (string-ascii 100),
    dispute-type: (string-ascii 50),
    description: (string-ascii 500),
    claimed-damages: uint,
    arbitrator-id: uint,
    status: (string-ascii 20),
    filing-date: uint,
    resolution-date: uint,
    decision: (string-ascii 500),
    awarded-amount: uint,
    complainant-stake: uint,
    respondent-stake: uint
  }
)

(define-map evidence-submissions
  { evidence-id: uint }
  {
    dispute-id: uint,
    submitter: principal,
    evidence-type: (string-ascii 30),
    description: (string-ascii 300),
    hash: (buff 32),
    submission-date: uint,
    verified: bool
  }
)

(define-map dispute-stakes
  { dispute-id: uint, party: principal }
  { amount: uint, deposited: bool }
)

;; Arbitrator Management Functions

(define-public (register-arbitrator
  (name (string-ascii 50))
  (specialization (string-ascii 100))
)
  (let
    (
      (arbitrator-id (var-get next-arbitrator-id))
      (caller tx-sender)
      (required-stake u10000000) ;; 10 STX minimum stake
    )
    (asserts! (>= (stx-get-balance caller) required-stake) ERR-INSUFFICIENT-STAKE)
    (asserts! (is-none (map-get? arbitrator-by-address { address: caller })) ERR-ALREADY-EXISTS)

    ;; Transfer stake to contract
    (try! (stx-transfer? required-stake caller (as-contract tx-sender)))

    (map-set arbitrators
      { arbitrator-id: arbitrator-id }
      {
        address: caller,
        name: name,
        specialization: specialization,
        cases-resolved: u0,
        success-rate: u0,
        active: true,
        stake-amount: required-stake,
        registration-block: block-height
      }
    )

    (map-set arbitrator-by-address
      { address: caller }
      { arbitrator-id: arbitrator-id }
    )

    (var-set next-arbitrator-id (+ arbitrator-id u1))
    (ok arbitrator-id)
  )
)

;; Dispute Management Functions

(define-public (file-dispute
  (respondent principal)
  (batch-identifier (string-ascii 100))
  (dispute-type (string-ascii 50))
  (description (string-ascii 500))
  (claimed-damages uint)
)
  (let
    (
      (dispute-id (var-get next-dispute-id))
      (caller tx-sender)
      (arbitration-cost (var-get arbitration-fee))
    )
    (asserts! (not (is-eq caller respondent)) ERR-INVALID-INPUT)
    (asserts! (> claimed-damages u0) ERR-INVALID-INPUT)
    (asserts! (>= (stx-get-balance caller) arbitration-cost) ERR-INSUFFICIENT-STAKE)

    ;; Transfer arbitration fee
    (try! (stx-transfer? arbitration-cost caller (as-contract tx-sender)))

    (map-set disputes
      { dispute-id: dispute-id }
      {
        complainant: caller,
        respondent: respondent,
        batch-identifier: batch-identifier,
        dispute-type: dispute-type,
        description: description,
        claimed-damages: claimed-damages,
        arbitrator-id: u0,
        status: "Filed",
        filing-date: block-height,
        resolution-date: u0,
        decision: "",
        awarded-amount: u0,
        complainant-stake: arbitration-cost,
        respondent-stake: u0
      }
    )

    (map-set dispute-stakes
      { dispute-id: dispute-id, party: caller }
      { amount: arbitration-cost, deposited: true }
    )

    (var-set next-dispute-id (+ dispute-id u1))
    (ok dispute-id)
  )
)

(define-public (respond-to-dispute (dispute-id uint))
  (let
    (
      (dispute (unwrap! (map-get? disputes { dispute-id: dispute-id }) ERR-DISPUTE-NOT-FOUND))
      (caller tx-sender)
      (arbitration-cost (var-get arbitration-fee))
    )
    (asserts! (is-eq caller (get respondent dispute)) ERR-NOT-AUTHORIZED)
    (asserts! (is-eq (get status dispute) "Filed") ERR-INVALID-STATUS)
    (asserts! (>= (stx-get-balance caller) arbitration-cost) ERR-INSUFFICIENT-STAKE)

    ;; Transfer arbitration fee
    (try! (stx-transfer? arbitration-cost caller (as-contract tx-sender)))

    (map-set disputes
      { dispute-id: dispute-id }
      (merge dispute {
        status: "Active",
        respondent-stake: arbitration-cost
      })
    )

    (map-set dispute-stakes
      { dispute-id: dispute-id, party: caller }
      { amount: arbitration-cost, deposited: true }
    )

    (ok true)
  )
)

(define-public (assign-arbitrator (dispute-id uint) (arbitrator-id uint))
  (let
    (
      (dispute (unwrap! (map-get? disputes { dispute-id: dispute-id }) ERR-DISPUTE-NOT-FOUND))
      (arbitrator (unwrap! (map-get? arbitrators { arbitrator-id: arbitrator-id }) ERR-ARBITRATOR-NOT-FOUND))
    )
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (asserts! (is-eq (get status dispute) "Active") ERR-INVALID-STATUS)
    (asserts! (get active arbitrator) ERR-ARBITRATOR-NOT-FOUND)

    (map-set disputes
      { dispute-id: dispute-id }
      (merge dispute {
        arbitrator-id: arbitrator-id,
        status: "Under Review"
      })
    )
    (ok true)
  )
)

(define-public (submit-evidence
  (dispute-id uint)
  (evidence-type (string-ascii 30))
  (description (string-ascii 300))
  (evidence-hash (buff 32))
)
  (let
    (
      (evidence-id (var-get next-evidence-id))
      (dispute (unwrap! (map-get? disputes { dispute-id: dispute-id }) ERR-DISPUTE-NOT-FOUND))
      (caller tx-sender)
    )
    (asserts! (or (is-eq caller (get complainant dispute)) (is-eq caller (get respondent dispute))) ERR-NOT-AUTHORIZED)
    (asserts! (is-eq (get status dispute) "Under Review") ERR-INVALID-STATUS)

    (map-set evidence-submissions
      { evidence-id: evidence-id }
      {
        dispute-id: dispute-id,
        submitter: caller,
        evidence-type: evidence-type,
        description: description,
        hash: evidence-hash,
        submission-date: block-height,
        verified: false
      }
    )

    (var-set next-evidence-id (+ evidence-id u1))
    (ok evidence-id)
  )
)

(define-public (resolve-dispute
  (dispute-id uint)
  (decision (string-ascii 500))
  (awarded-amount uint)
)
  (let
    (
      (dispute (unwrap! (map-get? disputes { dispute-id: dispute-id }) ERR-DISPUTE-NOT-FOUND))
      (arbitrator-data (unwrap! (map-get? arbitrator-by-address { address: tx-sender }) ERR-NOT-AUTHORIZED))
      (arbitrator-id (get arbitrator-id arbitrator-data))
      (arbitrator (unwrap! (map-get? arbitrators { arbitrator-id: arbitrator-id }) ERR-ARBITRATOR-NOT-FOUND))
    )
    (asserts! (is-eq arbitrator-id (get arbitrator-id dispute)) ERR-NOT-AUTHORIZED)
    (asserts! (is-eq (get status dispute) "Under Review") ERR-INVALID-STATUS)
    (asserts! (<= awarded-amount (get claimed-damages dispute)) ERR-INVALID-INPUT)

    (map-set disputes
      { dispute-id: dispute-id }
      (merge dispute {
        status: "Resolved",
        resolution-date: block-height,
        decision: decision,
        awarded-amount: awarded-amount
      })
    )

    ;; Update arbitrator statistics
    (map-set arbitrators
      { arbitrator-id: arbitrator-id }
      (merge arbitrator {
        cases-resolved: (+ (get cases-resolved arbitrator) u1)
      })
    )

    ;; Execute payment if awarded
    (if (> awarded-amount u0)
      (as-contract (stx-transfer? awarded-amount tx-sender (get complainant dispute)))
      (ok true)
    )
  )
)

;; Read-only Functions

(define-read-only (get-arbitrator (arbitrator-id uint))
  (map-get? arbitrators { arbitrator-id: arbitrator-id })
)

(define-read-only (get-dispute (dispute-id uint))
  (map-get? disputes { dispute-id: dispute-id })
)

(define-read-only (get-evidence (evidence-id uint))
  (map-get? evidence-submissions { evidence-id: evidence-id })
)

(define-read-only (get-arbitration-fee)
  (var-get arbitration-fee)
)

(define-read-only (get-next-dispute-id)
  (var-get next-dispute-id)
)
