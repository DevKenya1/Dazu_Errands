import type { AppDeps } from "../deps";
import { GetMe, RequestOtp, VerifyOtp } from "./auth";
import { GetPaymentIntent, SimulatePayment, StartCheckout } from "./checkout";
import { DescribeJobs } from "./describe";
import { FileComplaint, RateJob } from "./feedback";
import { AttachJobPhoto, GetFile, UploadFile } from "./files";
import {
  ListAdminJobs,
  ListComplaints,
  ListPanicAlerts,
  ListPendingVerifications,
  ListRunners,
  ResetDemoData,
  ResolveComplaint,
  ReviewVerification,
  UpdatePanicAlert,
} from "./admin";
import { GetEarnings, ListMyVerifications, SubmitVerification } from "./verification";
import { CreateTrackingLink, GetPublicTracking, RevokeTrackingLink } from "./tracking";
import { DispatchPendingJobs, OfferJob } from "./dispatch";
import {
  AcceptJob,
  AdvanceJobStatus,
  CancelJob,
  CompleteJob,
  DeclineJob,
  DisputeJob,
  ResolveDispute,
  VerifyDeliveryPin,
} from "./lifecycle";
import { HoldPayment, RefundPayment, ReleasePayment, RetryFailedRefunds } from "./payments";
import { AddCircleMember, AddFavouriteRunner, CreateCircle, ListFavouriteRunners, ListMyCircles, RemoveCircleMember, RemoveFavouriteRunner } from "./social";
import { GetJob, GetJobEvents, ListMyJobs } from "./queries";
import { GetQuote, RequestErrand } from "./requestErrand";
import { GetRunnerProfile, SetRunnerOnline, UpdateRunnerLocation } from "./runners";
import { RaisePanicAlert } from "./safety";

/** Every use case, constructed once. The HTTP layer calls these and nothing else in the application. */
export function buildUseCases(deps: AppDeps) {
  return {
    requestOtp: new RequestOtp(deps),
    verifyOtp: new VerifyOtp(deps),
    getMe: new GetMe(deps),
    getQuote: new GetQuote(),
    requestErrand: new RequestErrand(deps),
    startCheckout: new StartCheckout(deps),
    getPaymentIntent: new GetPaymentIntent(deps),
    simulatePayment: new SimulatePayment(deps),
    describeJobs: new DescribeJobs(deps),
    listPendingVerifications: new ListPendingVerifications(deps),
    reviewVerification: new ReviewVerification(deps),
    listRunners: new ListRunners(deps),
    listAdminJobs: new ListAdminJobs(deps),
    listPanicAlerts: new ListPanicAlerts(deps),
    updatePanicAlert: new UpdatePanicAlert(deps),
    listComplaints: new ListComplaints(deps),
    resolveComplaint: new ResolveComplaint(deps),
    resetDemoData: new ResetDemoData(deps),
    submitVerification: new SubmitVerification(deps),
    listMyVerifications: new ListMyVerifications(deps),
    getEarnings: new GetEarnings(deps),
    createTrackingLink: new CreateTrackingLink(deps),
    revokeTrackingLink: new RevokeTrackingLink(deps),
    getPublicTracking: new GetPublicTracking(deps),
    rateJob: new RateJob(deps),
    fileComplaint: new FileComplaint(deps),
    uploadFile: new UploadFile(deps),
    getFile: new GetFile(deps),
    attachJobPhoto: new AttachJobPhoto(deps),
    offerJob: new OfferJob(deps),
    dispatchPendingJobs: new DispatchPendingJobs(deps),
    acceptJob: new AcceptJob(deps),
    declineJob: new DeclineJob(deps),
    advanceJobStatus: new AdvanceJobStatus(deps),
    verifyDeliveryPin: new VerifyDeliveryPin(deps),
    completeJob: new CompleteJob(deps),
    cancelJob: new CancelJob(deps),
    disputeJob: new DisputeJob(deps),
    resolveDispute: new ResolveDispute(deps),
    holdPayment: new HoldPayment(deps),
    releasePayment: new ReleasePayment(deps),
    refundPayment: new RefundPayment(deps),
    retryFailedRefunds: new RetryFailedRefunds(deps),
    addFavouriteRunner: new AddFavouriteRunner(deps),
    removeFavouriteRunner: new RemoveFavouriteRunner(deps),
    listFavouriteRunners: new ListFavouriteRunners(deps),
    createCircle: new CreateCircle(deps),
    listMyCircles: new ListMyCircles(deps),
    addCircleMember: new AddCircleMember(deps),
    removeCircleMember: new RemoveCircleMember(deps),
    getJob: new GetJob(deps),
    getJobEvents: new GetJobEvents(deps),
    listMyJobs: new ListMyJobs(deps),
    getRunnerProfile: new GetRunnerProfile(deps),
    setRunnerOnline: new SetRunnerOnline(deps),
    updateRunnerLocation: new UpdateRunnerLocation(deps),
    raisePanicAlert: new RaisePanicAlert(deps),
  };
}

export type UseCases = ReturnType<typeof buildUseCases>;
