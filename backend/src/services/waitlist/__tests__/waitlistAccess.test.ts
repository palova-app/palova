import '../../../__mocks__/prisma';
import { prismaMock } from '../../../__mocks__/prisma';
import { Prisma } from '@prisma/client';
import { assertMatchWaitlistAccess, confirmWaitlistHold, prepareWaitlistHold } from '../waitlistAccess';
const tx = prismaMock as unknown as Prisma.TransactionClient;
const future = (hours: number) => new Date(Date.now() + hours * 3_600_000);
function request(extra = {}) {
  return { id:'w1', userId:'u1', clubId:'c1', matchId:null, status:'OFFERED', startTime:future(24), endTime:future(25.5),
    offerExpiresAt:future(0.05), automaticUntil:future(21), consentAt:new Date(), maxPriceCents:4800,
    club:{status:'ACTIVE',waitlistPolicy:{automaticEnabled:true},requireOnlinePayment:false, requireCardFingerprint:false}, ...extra };
}
beforeEach(() => { prismaMock.clubMembership.findUnique.mockResolvedValue({status:'ACTIVE'} as never);prismaMock.reservation.count.mockResolvedValue(0); });
describe('Waitlist admission guards inside the booking transaction', () => {
  it('protects the last place from a competing direct join', async () => {
    prismaMock.waitlistRequest.count.mockResolvedValue(1);
    await expect(assertMatchWaitlistAccess(tx,'m1','u2',4,3)).rejects.toThrow('WAITLIST_PRIORITY_RESERVED');
    expect(prismaMock.waitlistRequest.count).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({userId:{not:'u2'}})}));
  });
  it('leaves spare unreserved places available', async () => {
    prismaMock.waitlistRequest.count.mockResolvedValue(1);
    await expect(assertMatchWaitlistAccess(tx,'m1','u2',4,2)).resolves.toBeUndefined();
  });
  it('keeps the established full-match error when no offers exist', async () => {
    prismaMock.waitlistRequest.count.mockResolvedValue(0);
    await expect(assertMatchWaitlistAccess(tx,'m1','u2',4,4)).resolves.toBeUndefined();
  });
  it('refuses an automatic confirmation after the player revoked consent', async () => {
    prismaMock.waitlistRequest.findUnique.mockResolvedValue(request({automaticUntil:null}) as never);
    await expect(confirmWaitlistHold(tx,'w1','u1',4800,true)).rejects.toThrow('WAITLIST_AUTOMATIC_EXPIRED');
    expect(prismaMock.waitlistRequest.update).not.toHaveBeenCalled();
  });
  it('refuses expired offers even during a manual confirmation', async () => {
    prismaMock.waitlistRequest.findUnique.mockResolvedValue(request({offerExpiresAt:new Date(0)}) as never);
    await expect(confirmWaitlistHold(tx,'w1','u1',4800,false)).rejects.toThrow('WAITLIST_OFFER_EXPIRED');
  });
  it('never exempts automatic booking from online payment', async () => {
    const req=request();req.club.requireOnlinePayment=true;
    prismaMock.waitlistRequest.findUnique.mockResolvedValue(req as never);
    await expect(confirmWaitlistHold(tx,'w1','u1',4800,true)).rejects.toThrow('ONLINE_PAYMENT_REQUIRED');
  });
  it('rejects a changed budget or schedule without consuming the request', async () => {
    prismaMock.waitlistRequest.findUnique.mockResolvedValue(request() as never);
    await expect(confirmWaitlistHold(tx,'w1','u1',4900,true)).rejects.toThrow('WAITLIST_AUTOMATIC_EXPIRED');
    prismaMock.reservation.count.mockResolvedValue(1);
    await expect(confirmWaitlistHold(tx,'w1','u1',4800,false)).rejects.toThrow('WAITLIST_SCHEDULE_CONFLICT');
  });
  it('commits the request and closes alternatives only after successful validation', async () => {
    prismaMock.waitlistRequest.findUnique.mockResolvedValue(request() as never);
    await confirmWaitlistHold(tx,'w1','u1',4800,true);
    expect(prismaMock.waitlistRequest.update).toHaveBeenCalledWith({where:{id:'w1'},data:{status:'CONFIRMED',activeKey:null}});
    expect(prismaMock.waitlistRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({status:{in:['WAITING','AVAILABLE']}})}));
  });
  it('rejects a stale or foreign request when acquiring a hold', async () => {
    const req=request({status:'WAITING',resourceIds:[]});prismaMock.waitlistRequest.findUnique.mockResolvedValue(req as never);
    await expect(prepareWaitlistHold(tx,{requestId:'w1',expiresAt:future(0.05),opportunityKey:'slot:r1'},
      {userId:'u2',resourceId:'r1',startTime:req.startTime,endTime:req.endTime,priceCents:100})).rejects.toThrow('WAITLIST_CHANGED');
  });
});
