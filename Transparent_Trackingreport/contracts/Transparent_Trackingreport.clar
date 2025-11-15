;; Transparent Tracking and Reporting Contract
;; This contract provides transparent tracking of items/shipments with full audit trail

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-already-exists (err u103))
(define-constant err-invalid-status (err u104))

;; Data Variables
(define-data-var tracking-nonce uint u0)

;; Data Maps
(define-map tracking-items
  { tracking-id: uint }
  {
    item-name: (string-ascii 100),
    description: (string-ascii 500),
    current-status: (string-ascii 50),
    owner: principal,
    created-by: principal,
    is-active: bool
  }
)

(define-map tracking-events
  { tracking-id: uint, event-id: uint }
  {
    event-type: (string-ascii 50),
    event-description: (string-ascii 500),
    location: (string-ascii 100),
    actor: principal,
    tx-id: uint
  }
)

(define-map item-event-count
  { tracking-id: uint }
  { count: uint }
)

(define-map authorized-reporters
  { reporter: principal }
  { is-authorized: bool }
)

;; Authorization Functions
(define-public (authorize-reporter (reporter principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (ok (map-set authorized-reporters { reporter: reporter } { is-authorized: true }))
  )
)

(define-public (revoke-reporter (reporter principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (ok (map-set authorized-reporters { reporter: reporter } { is-authorized: false }))
  )
)

(define-read-only (is-authorized (reporter principal))
  (default-to false 
    (get is-authorized 
      (map-get? authorized-reporters { reporter: reporter })
    )
  )
)

;; Tracking Item Functions
(define-public (create-tracking-item 
    (item-name (string-ascii 100))
    (description (string-ascii 500))
    (initial-status (string-ascii 50))
  )
  (let
    (
      (new-id (+ (var-get tracking-nonce) u1))
    )
    (asserts! (is-none (map-get? tracking-items { tracking-id: new-id })) err-already-exists)
    
    (map-set tracking-items
      { tracking-id: new-id }
      {
        item-name: item-name,
        description: description,
        current-status: initial-status,
        owner: tx-sender,
        created-by: tx-sender,
        is-active: true
      }
    )
    
    (map-set item-event-count
      { tracking-id: new-id }
      { count: u0 }
    )
    
    (var-set tracking-nonce new-id)
    (ok new-id)
  )
)

;; Add Event to Tracking Item
(define-public (add-tracking-event
    (tracking-id uint)
    (event-type (string-ascii 50))
    (event-description (string-ascii 500))
    (location (string-ascii 100))
  )
  (let
    (
      (item (unwrap! (map-get? tracking-items { tracking-id: tracking-id }) err-not-found))
      (event-count-data (unwrap! (map-get? item-event-count { tracking-id: tracking-id }) err-not-found))
      (current-count (get count event-count-data))
      (new-event-id (+ current-count u1))
    )
    (asserts! 
      (or 
        (is-eq tx-sender (get owner item))
        (is-authorized tx-sender)
      ) 
      err-unauthorized
    )
    (asserts! (get is-active item) err-invalid-status)
    
    (map-set tracking-events
      { tracking-id: tracking-id, event-id: new-event-id }
      {
        event-type: event-type,
        event-description: event-description,
        location: location,
        actor: tx-sender,
        tx-id: new-event-id
      }
    )
    
    (map-set item-event-count
      { tracking-id: tracking-id }
      { count: new-event-id }
    )
    
    (ok new-event-id)
  )
)

;; Update Status
(define-public (update-status
    (tracking-id uint)
    (new-status (string-ascii 50))
  )
  (let
    (
      (item (unwrap! (map-get? tracking-items { tracking-id: tracking-id }) err-not-found))
    )
    (asserts! 
      (or 
        (is-eq tx-sender (get owner item))
        (is-authorized tx-sender)
      ) 
      err-unauthorized
    )
    
    (map-set tracking-items
      { tracking-id: tracking-id }
      (merge item { current-status: new-status })
    )
    (ok true)
  )
)

;; Transfer Ownership
(define-public (transfer-ownership
    (tracking-id uint)
    (new-owner principal)
  )
  (let
    (
      (item (unwrap! (map-get? tracking-items { tracking-id: tracking-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get owner item)) err-unauthorized)
    
    (map-set tracking-items
      { tracking-id: tracking-id }
      (merge item { owner: new-owner })
    )
    (ok true)
  )
)

;; Deactivate Item
(define-public (deactivate-item (tracking-id uint))
  (let
    (
      (item (unwrap! (map-get? tracking-items { tracking-id: tracking-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get owner item)) err-unauthorized)
    
    (map-set tracking-items
      { tracking-id: tracking-id }
      (merge item { is-active: false })
    )
    (ok true)
  )
)

;; Read-Only Functions for Reporting
(define-read-only (get-tracking-item (tracking-id uint))
  (map-get? tracking-items { tracking-id: tracking-id })
)

(define-read-only (get-tracking-event (tracking-id uint) (event-id uint))
  (map-get? tracking-events { tracking-id: tracking-id, event-id: event-id })
)

(define-read-only (get-event-count (tracking-id uint))
  (default-to u0
    (get count
      (map-get? item-event-count { tracking-id: tracking-id })
    )
  )
)

(define-read-only (get-current-nonce)
  (var-get tracking-nonce)
)

(define-read-only (get-item-status (tracking-id uint))
  (match (map-get? tracking-items { tracking-id: tracking-id })
    item (ok (get current-status item))
    err-not-found
  )
)

(define-read-only (get-item-owner (tracking-id uint))
  (match (map-get? tracking-items { tracking-id: tracking-id })
    item (ok (get owner item))
    err-not-found
  )
)

;; Batch Query Function (returns multiple event IDs to check)
(define-read-only (get-event-range (tracking-id uint) (start uint) (end uint))
  (ok {
    tracking-id: tracking-id,
    start: start,
    end: end,
    total-events: (get-event-count tracking-id)
  })
)