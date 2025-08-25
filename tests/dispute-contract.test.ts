import { describe, it, expect, beforeEach } from "vitest"

let disputeState = {
  arbitrators: new Map(),
  disputes: new Map(),
  evidence: new Map(),
  nextArbitratorId: 1,
  nextDisputeId: 1,
  nextEvidenceId: 1,
  arbitrationFee: 1000000,
}

const mockDisputeContract = {
  registerArbitrator: (name, specialization, caller, balance) => {
    const requiredStake = 10000000
    if (balance < requiredStake) {
      return { error: "ERR-INSUFFICIENT-STAKE" }
    }
    
    const arbitratorId = disputeState.nextArbitratorId
    disputeState.arbitrators.set(arbitratorId, {
      address: caller,
      name,
      specialization,
      casesResolved: 0,
      successRate: 0,
      active: true,
      stakeAmount: requiredStake,
    })
    disputeState.nextArbitratorId++
    return { success: arbitratorId }
  },
  
  fileDispute: (respondent, batchId, disputeType, description, claimedDamages, caller, balance) => {
    if (caller === respondent) {
      return { error: "ERR-INVALID-INPUT" }
    }
    if (claimedDamages <= 0) {
      return { error: "ERR-INVALID-INPUT" }
    }
    if (balance < disputeState.arbitrationFee) {
      return { error: "ERR-INSUFFICIENT-STAKE" }
    }
    
    const disputeId = disputeState.nextDisputeId
    disputeState.disputes.set(disputeId, {
      complainant: caller,
      respondent,
      batchIdentifier: batchId,
      disputeType,
      description,
      claimedDamages,
      arbitratorId: 0,
      status: "Filed",
      filingDate: 1000,
      resolutionDate: 0,
      decision: "",
      awardedAmount: 0,
      complainantStake: disputeState.arbitrationFee,
      respondentStake: 0,
    })
    disputeState.nextDisputeId++
    return { success: disputeId }
  },
  
  respondToDispute: (disputeId, caller, balance) => {
    const dispute = disputeState.disputes.get(disputeId)
    if (!dispute) {
      return { error: "ERR-DISPUTE-NOT-FOUND" }
    }
    if (caller !== dispute.respondent) {
      return { error: "ERR-NOT-AUTHORIZED" }
    }
    if (dispute.status !== "Filed") {
      return { error: "ERR-INVALID-STATUS" }
    }
    if (balance < disputeState.arbitrationFee) {
      return { error: "ERR-INSUFFICIENT-STAKE" }
    }
    
    const updatedDispute = { ...dispute }
    updatedDispute.status = "Active"
    updatedDispute.respondentStake = disputeState.arbitrationFee
    disputeState.disputes.set(disputeId, updatedDispute)
    return { success: true }
  },
  
  assignArbitrator: (disputeId, arbitratorId) => {
    const dispute = disputeState.disputes.get(disputeId)
    const arbitrator = disputeState.arbitrators.get(arbitratorId)
    
    if (!dispute) {
      return { error: "ERR-DISPUTE-NOT-FOUND" }
    }
    if (!arbitrator || !arbitrator.active) {
      return { error: "ERR-ARBITRATOR-NOT-FOUND" }
    }
    if (dispute.status !== "Active") {
      return { error: "ERR-INVALID-STATUS" }
    }
    
    const updatedDispute = { ...dispute }
    updatedDispute.arbitratorId = arbitratorId
    updatedDispute.status = "Under Review"
    disputeState.disputes.set(disputeId, updatedDispute)
    return { success: true }
  },
  
  submitEvidence: (disputeId, evidenceType, description, evidenceHash, caller) => {
    const dispute = disputeState.disputes.get(disputeId)
    if (!dispute) {
      return { error: "ERR-DISPUTE-NOT-FOUND" }
    }
    if (caller !== dispute.complainant && caller !== dispute.respondent) {
      return { error: "ERR-NOT-AUTHORIZED" }
    }
    if (dispute.status !== "Under Review") {
      return { error: "ERR-INVALID-STATUS" }
    }
    
    const evidenceId = disputeState.nextEvidenceId
    disputeState.evidence.set(evidenceId, {
      disputeId,
      submitter: caller,
      evidenceType,
      description,
      hash: evidenceHash,
      submissionDate: 1000,
      verified: false,
    })
    disputeState.nextEvidenceId++
    return { success: evidenceId }
  },
  
  resolveDispute: (disputeId, decision, awardedAmount, caller) => {
    const dispute = disputeState.disputes.get(disputeId)
    if (!dispute) {
      return { error: "ERR-DISPUTE-NOT-FOUND" }
    }
    
    const arbitrator = disputeState.arbitrators.get(dispute.arbitratorId)
    if (!arbitrator || arbitrator.address !== caller) {
      return { error: "ERR-NOT-AUTHORIZED" }
    }
    if (dispute.status !== "Under Review") {
      return { error: "ERR-INVALID-STATUS" }
    }
    if (awardedAmount > dispute.claimedDamages) {
      return { error: "ERR-INVALID-INPUT" }
    }
    
    const updatedDispute = { ...dispute }
    updatedDispute.status = "Resolved"
    updatedDispute.resolutionDate = 1000
    updatedDispute.decision = decision
    updatedDispute.awardedAmount = awardedAmount
    disputeState.disputes.set(disputeId, updatedDispute)
    
    // Update arbitrator statistics
    const updatedArbitrator = { ...arbitrator }
    updatedArbitrator.casesResolved++
    disputeState.arbitrators.set(dispute.arbitratorId, updatedArbitrator)
    
    return { success: true }
  },
}

describe("Dispute Contract", () => {
  beforeEach(() => {
    disputeState = {
      arbitrators: new Map(),
      disputes: new Map(),
      evidence: new Map(),
      nextArbitratorId: 1,
      nextDisputeId: 1,
      nextEvidenceId: 1,
      arbitrationFee: 1000000,
    }
  })
  
  describe("Arbitrator Registration", () => {
    it("should register arbitrator with sufficient stake", () => {
      const result = mockDisputeContract.registerArbitrator(
          "John Arbitrator",
          "Agricultural Disputes",
          "arbitrator1",
          15000000,
      )
      expect(result.success).toBe(1)
      expect(disputeState.arbitrators.get(1).name).toBe("John Arbitrator")
    })
    
    it("should reject registration with insufficient stake", () => {
      const result = mockDisputeContract.registerArbitrator("Poor Arbitrator", "General", "arbitrator2", 5000000)
      expect(result.error).toBe("ERR-INSUFFICIENT-STAKE")
    })
  })
  
  describe("Dispute Filing", () => {
    it("should file dispute with valid parameters", () => {
      const result = mockDisputeContract.fileDispute(
          "respondent1",
          "BATCH001",
          "Quality Issue",
          "Poor quality delivery",
          5000000,
          "complainant1",
          2000000,
      )
      expect(result.success).toBe(1)
      expect(disputeState.disputes.get(1).status).toBe("Filed")
      expect(disputeState.disputes.get(1).claimedDamages).toBe(5000000)
    })
    
    it("should reject self-dispute", () => {
      const result = mockDisputeContract.fileDispute(
          "user1",
          "BATCH002",
          "Self Issue",
          "Cannot dispute self",
          1000000,
          "user1",
          2000000,
      )
      expect(result.error).toBe("ERR-INVALID-INPUT")
    })
    
    it("should reject dispute with insufficient balance", () => {
      const result = mockDisputeContract.fileDispute(
          "respondent2",
          "BATCH003",
          "Issue",
          "Description",
          2000000,
          "complainant2",
          500000,
      )
      expect(result.error).toBe("ERR-INSUFFICIENT-STAKE")
    })
  })
  
  describe("Dispute Response", () => {
    beforeEach(() => {
      mockDisputeContract.fileDispute(
          "respondent1",
          "BATCH001",
          "Quality Issue",
          "Description",
          3000000,
          "complainant1",
          2000000,
      )
    })
    
    it("should allow respondent to respond to dispute", () => {
      const result = mockDisputeContract.respondToDispute(1, "respondent1", 2000000)
      expect(result.success).toBe(true)
      expect(disputeState.disputes.get(1).status).toBe("Active")
    })
    
    it("should reject response from wrong party", () => {
      const result = mockDisputeContract.respondToDispute(1, "wrongparty", 2000000)
      expect(result.error).toBe("ERR-NOT-AUTHORIZED")
    })
    
    it("should reject response with insufficient balance", () => {
      const result = mockDisputeContract.respondToDispute(1, "respondent1", 500000)
      expect(result.error).toBe("ERR-INSUFFICIENT-STAKE")
    })
  })
  
  describe("Arbitrator Assignment", () => {
    beforeEach(() => {
      mockDisputeContract.registerArbitrator("Arbitrator", "General", "arbitrator1", 15000000)
      mockDisputeContract.fileDispute(
          "respondent1",
          "BATCH001",
          "Issue",
          "Description",
          2000000,
          "complainant1",
          2000000,
      )
      mockDisputeContract.respondToDispute(1, "respondent1", 2000000)
    })
    
    it("should assign arbitrator to active dispute", () => {
      const result = mockDisputeContract.assignArbitrator(1, 1)
      expect(result.success).toBe(true)
      expect(disputeState.disputes.get(1).status).toBe("Under Review")
      expect(disputeState.disputes.get(1).arbitratorId).toBe(1)
    })
    
    it("should reject assignment to non-existent dispute", () => {
      const result = mockDisputeContract.assignArbitrator(999, 1)
      expect(result.error).toBe("ERR-DISPUTE-NOT-FOUND")
    })
  })
  
  describe("Evidence Submission", () => {
    beforeEach(() => {
      mockDisputeContract.registerArbitrator("Arbitrator", "General", "arbitrator1", 15000000)
      mockDisputeContract.fileDispute(
          "respondent1",
          "BATCH001",
          "Issue",
          "Description",
          2000000,
          "complainant1",
          2000000,
      )
      mockDisputeContract.respondToDispute(1, "respondent1", 2000000)
      mockDisputeContract.assignArbitrator(1, 1)
    })
    
    it("should allow complainant to submit evidence", () => {
      const result = mockDisputeContract.submitEvidence(1, "Photo", "Damaged goods photo", "hash123", "complainant1")
      expect(result.success).toBe(1)
      expect(disputeState.evidence.get(1).evidenceType).toBe("Photo")
    })
    
    it("should allow respondent to submit evidence", () => {
      const result = mockDisputeContract.submitEvidence(1, "Document", "Quality certificate", "hash456", "respondent1")
      expect(result.success).toBe(1)
    })
    
    it("should reject evidence from unauthorized party", () => {
      const result = mockDisputeContract.submitEvidence(1, "Document", "Fake evidence", "hash789", "unauthorized")
      expect(result.error).toBe("ERR-NOT-AUTHORIZED")
    })
  })
  
  describe("Dispute Resolution", () => {
    beforeEach(() => {
      mockDisputeContract.registerArbitrator("Arbitrator", "General", "arbitrator1", 15000000)
      mockDisputeContract.fileDispute(
          "respondent1",
          "BATCH001",
          "Issue",
          "Description",
          5000000,
          "complainant1",
          2000000,
      )
      mockDisputeContract.respondToDispute(1, "respondent1", 2000000)
      mockDisputeContract.assignArbitrator(1, 1)
    })
    
    it("should resolve dispute with partial award", () => {
      const result = mockDisputeContract.resolveDispute(1, "Partial fault found", 3000000, "arbitrator1")
      expect(result.success).toBe(true)
      expect(disputeState.disputes.get(1).status).toBe("Resolved")
      expect(disputeState.disputes.get(1).awardedAmount).toBe(3000000)
    })
    
    it("should resolve dispute with no award", () => {
      const result = mockDisputeContract.resolveDispute(1, "No fault found", 0, "arbitrator1")
      expect(result.success).toBe(true)
      expect(disputeState.disputes.get(1).awardedAmount).toBe(0)
    })
    
    it("should reject resolution from unauthorized arbitrator", () => {
      const result = mockDisputeContract.resolveDispute(1, "Decision", 2000000, "unauthorized")
      expect(result.error).toBe("ERR-NOT-AUTHORIZED")
    })
    
    it("should reject award exceeding claimed damages", () => {
      const result = mockDisputeContract.resolveDispute(1, "Excessive award", 6000000, "arbitrator1")
      expect(result.error).toBe("ERR-INVALID-INPUT")
    })
  })
})
