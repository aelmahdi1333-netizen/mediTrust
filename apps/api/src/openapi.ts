const uuid = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date-time' };
const nullableDate = { ...date, nullable: true };
const email = { type: 'string', format: 'email' };
const membershipRole = { type: 'string', enum: ['ADMIN', 'MEMBER', 'DOCTOR', 'CALL_CENTER'] };
const string = { type: 'string' };
const object = (properties: Record<string, unknown>) => ({ type: 'object', required: Object.keys(properties), properties });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const rows = (schema: object) => ({ type: 'array', items: schema });
const json = (schema: object) => ({ 'application/json': { schema } });
const pathId = (name: string) => ({ name, in: 'path', required: true, schema: uuid });
const errors = Object.fromEntries(Object.entries({
  400: 'Invalid request', 401: 'Valid access token required', 403: 'Permission or MFA required',
  404: 'Resource unavailable', 409: 'Conflict with the current resource state', 503: 'Required service unavailable',
}).map(([status, description]) => [status, { description }]));

function operation(summary: string, schema: object, options: {
  created?: boolean; body?: object; params?: string[]; public?: boolean;
} = {}) {
  return {
    summary,
    ...(options.public ? { security: [] } : {}),
    ...(options.params ? { parameters: options.params.map(pathId) } : {}),
    ...(options.body ? { requestBody: { required: true, content: json(options.body) } } : {}),
    responses: { [options.created ? '201' : '200']: { description: 'Success', content: json(schema) }, ...errors },
  };
}

const account = { id: uuid, email, name: { ...string, nullable: true, maxLength: 160 }, patientId: uuid };
const membership = { id: uuid, companyId: uuid, role: membershipRole, joinedAt: date, endedAt: nullableDate };
const invitation = { id: uuid, role: membershipRole, expiresAt: date, consumedAt: nullableDate, revokedAt: nullableDate };
const entry = object({ kind: { ...string, enum: ['ALLERGY', 'CONDITION', 'MEDICATION', 'LAB_RESULT'] }, title: { ...string, maxLength: 180 },
  details: { type: 'object', additionalProperties: { ...string, nullable: true } }, occurredOn: { ...string, format: 'date' } });
entry.required = ['kind', 'title'];
const version = { type: 'integer', minimum: 0 };
const tokenPattern = { ...string, pattern: '^[A-Za-z0-9_-]{43}$' };
const delivery = { ...string, enum: ['email', 'manual'], default: 'email' };
const issuedInvitation = object({ ...invitation, email, token: tokenPattern });
issuedInvitation.required = Object.keys(invitation);
const inviteRequest = object({ email, delivery });
inviteRequest.required = ['email'];
const savedEntry = object({ ...entry.properties, id: uuid, createdAt: date, editedAt: nullableDate, archivedAt: nullableDate, version,
  documentId: { ...uuid, nullable: true }, occurredOn: nullableDate });
const entryEdit = object({ ...entry.properties, version });
entryEdit.required = [...entry.required, 'version'];
const count = { type: 'integer', minimum: 0 };
const totals = { type: 'object', additionalProperties: count };
const eventItem = object({ id: uuid, action: string, createdAt: date });
const supportKind = { ...string, enum: ['HELP', 'CORRECTION', 'DELETION'] };
const supportStatus = { ...string, enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED'] };
const supportInput = { kind: supportKind, message: { ...string, minLength: 1, maxLength: 1000 } };
const supportRequest = { id: uuid, ...supportInput, status: supportStatus, createdAt: date };
const platformAccount = object({ id: uuid, email, displayName: { ...string, nullable: true },
  platformRole: { ...string, enum: ['USER', 'OPERATOR'] }, disabledAt: nullableDate, createdAt: date });
const taskKind = { ...string, enum: ['APPOINTMENT', 'FOLLOW_UP', 'DOCUMENT', 'OTHER'] };
const taskInput = { kind: taskKind, title: { ...string, minLength: 1, maxLength: 180 }, dueAt: date };
const task = object({ id: uuid, ...taskInput, completedAt: nullableDate });
const branding = { portalLabel: { ...string, nullable: true, maxLength: 100 }, supportEmail: { ...email, nullable: true },
  accentColor: { ...string, nullable: true, pattern: '^#[0-9a-fA-F]{6}$' } };
const brandedCompany = object({ id: uuid, name: string, ...branding });
const summary = object({ name: { ...string, nullable: true }, entries: rows(object({ kind: string, title: string,
  dose: { ...string, nullable: true }, reviewedAt: date, source: string })) });
const card = { type: 'object', required: ['active'], properties: { active: { type: 'boolean' }, url: { ...string, format: 'uri' }, summary, publishedAt: date } };
const processingProvider = { ...string, enum: ['manual', 'local', 'openai', 'claude', 'gemini'] };
const document = object({ id: uuid, kind: { ...string, enum: ['PRESCRIPTION', 'LAB_REPORT'] }, status: string, version, createdAt: date,
  draft: { type: 'object', nullable: true }, provider: { ...string, nullable: true },
  requestedProvider: { ...string, enum: [...processingProvider.enum, 'mock', null], nullable: true } });
const emergencySelection = object({ ids: { ...rows(uuid), minItems: 1, maxItems: 20, uniqueItems: true }, versions: { ...rows(version), maxItems: 20 }, name: { ...string, maxLength: 120 },
  consent: { type: 'boolean', enum: [true] }, rotate: { type: 'boolean' } });
emergencySelection.required = ['ids', 'consent'];

const nullableString = { ...string, nullable: true };
const nullableUuid = { ...uuid, nullable: true };
const providerType = { ...string, enum: ['HOSPITAL','CLINIC','LAB','RADIOLOGY'] };
const directoryProvider = object({ id:uuid, companyId:uuid, name:string, type:providerType, area:string, addressLine:string, address:string, city:string, phone:nullableString, emergencyPhone:nullableString, open24Hours:{type:'boolean'}, photoPath:nullableString, photoUrl:nullableString, specialtyIds:rows(uuid) });
const directorySpecialty = object({ id:uuid,nameAr:string,nameEn:string,doctorCount:count });
const directoryDoctor = object({ doctorUserId:uuid,name:string,title:nullableString,specialtyId:nullableUuid,specialtyNameAr:nullableString,specialtyNameEn:nullableString,providerId:uuid,providerName:string,photoPath:nullableString,photoUrl:nullableString,canBook:{type:'boolean'},nextAvailableAt:nullableDate });
const directoryDoctorDetail = object({...directoryDoctor.properties,bioAr:nullableString,bioEn:nullableString,qualifications:nullableString,yearsOfExperience:{type:'integer',nullable:true,minimum:0,maximum:100},languages:rows(string),providers:rows(object({id:uuid,name:string}))});
const page = (item:object)=>object({items:rows(item),nextCursor:nullableString});
const queryParam=(name:string,schema:object)=>({name,in:'query',required:false,schema});
const listParams=[queryParam('limit',{type:'integer',minimum:1,maximum:50,default:20}),queryParam('cursor',string)];
const imageResponse=(id:string)=>({summary:'Read directory image',parameters:[pathId(id)],responses:{200:{description:'Image',content:{'image/jpeg':{schema:{type:'string',format:'binary'}},'image/png':{schema:{type:'string',format:'binary'}}}},...errors}});

const appointmentStatus={...string,enum:['CONFIRMED','CANCELLED_BY_PATIENT','CANCELLED_BY_PROVIDER','COMPLETED','NO_SHOW']};
const bookedAppointment=object({id:uuid,status:appointmentStatus,scheduledFor:date,durationMinutes:{type:'integer',minimum:1},reason:nullableString,patientId:uuid,dependentId:nullableUuid,dependentName:nullableString,doctorUserId:uuid,doctorName:string,specialtyNameAr:nullableString,providerId:uuid,providerName:string,providerArea:string,createdAt:date,cancelledAt:nullableDate,cancelReason:nullableString});
const appointmentResult=object({appointment:bookedAppointment});
const bookingInput=object({doctorUserId:uuid,providerId:uuid,specialtyId:uuid,slotId:uuid,dependentId:nullableUuid,reason:{...nullableString,maxLength:280}});
bookingInput.required=['doctorUserId','providerId','specialtyId','slotId'];
const cancelInput=object({reason:{...nullableString,maxLength:280}});cancelInput.required=[];
const bookingSlot=object({slotId:uuid,providerId:uuid,startsAt:date,endsAt:date});
const availabilityDay=object({date:{...string,format:'date'},slots:rows(bookingSlot)});
const homepage=object({nextAppointment:{...bookedAppointment,nullable:true},counts:object({documentsReadyForReview:count,unreadNotifications:count,upcomingAppointments:count}),providers:rows(directoryProvider),specialties:rows(directorySpecialty)});
const savedDirectory=object({id:uuid});
const providerInput=object({companyId:uuid,name:string,type:providerType,area:string,addressLine:string,city:string,phone:nullableString,emergencyPhone:nullableString,open24Hours:{type:'boolean'},active:{type:'boolean'},specialtyIds:rows(uuid)});providerInput.required=providerInput.required.filter(x=>x!=='phone'&&x!=='emergencyPhone');
const specialtyInput=object({code:string,nameAr:string,nameEn:string,sortOrder:{type:'integer'},active:{type:'boolean'}});
const doctorInput=object({userId:uuid,specialtyId:nullableUuid,title:nullableString,bioAr:nullableString,bioEn:nullableString,qualifications:nullableString,yearsOfExperience:{type:'integer',nullable:true,minimum:0,maximum:100},languages:rows(string),active:{type:'boolean'}});doctorInput.required=['userId','languages','active'];
const slotInput=object({doctorUserId:uuid,providerId:uuid,startsAt:date,endsAt:date});
const uploadPhoto={...operation('Upload directory image',savedDirectory,{params:['id'],created:true}),requestBody:{required:true,content:{'image/jpeg':{schema:{type:'string',format:'binary'}},'image/png':{schema:{type:'string',format:'binary'}}}}};

export const openApi = {
  openapi: '3.0.3',
  info: { title: 'Medical Insurance Portal API', version: '2.0.0' },
  servers: [{ url: '/v1' }],
  security: [{ oidcBearer: [] }],
  components: {
    securitySchemes: { oidcBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Account: object(account),
      Company: object({ id: uuid, name: string, status: { type: 'string', enum: ['PENDING', 'ACTIVE'] }, createdAt: date, activatedAt: nullableDate }),
      Membership: object(membership),
      Invitation: object(invitation),
    },
  },
  paths: {
    '/me/doctors/{doctorUserId}/availability': {get:{...operation('List open slots by day',object({days:rows(availabilityDay)})),parameters:[pathId('doctorUserId'),{...queryParam('providerId',uuid),required:true},queryParam('specialtyId',uuid),{...queryParam('from',{...string,format:'date'}),required:true},{...queryParam('to',{...string,format:'date'}),required:true}]}},
    '/me/appointments': {get:{...operation('List appointments',page(bookedAppointment)),parameters:[...listParams,queryParam('status',{...string,enum:['upcoming','past','cancelled']}),queryParam('dependentId',uuid)]},
      post:{...operation('Confirm a clinic appointment (409 SLOT_FACILITY_MISMATCH for a different slot provider)',appointmentResult,{body:bookingInput,created:true}),parameters:[{name:'Idempotency-Key',in:'header',required:true,schema:{...string,minLength:8,maxLength:128}}]}},
    '/me/appointments/{id}/cancel': {post:operation('Cancel appointment',appointmentResult,{body:cancelInput,params:['id']})},
    '/me/appointments/{id}/reschedule': {post:operation('Reschedule appointment',appointmentResult,{body:object({slotId:uuid}),params:['id']})},
    '/me/home': {get:operation('Patient booking home summary',homepage)},
    '/operations/directory/providers': {post:operation('Operator creates provider',savedDirectory,{body:providerInput,created:true})},
    '/operations/directory/providers/{id}': {post:operation('Operator edits provider',savedDirectory,{body:providerInput,params:['id'],created:true})},
    '/operations/directory/providers/{id}/photo': {post:uploadPhoto},
    '/operations/directory/specialties': {post:operation('Operator creates specialty',savedDirectory,{body:specialtyInput,created:true})},
    '/operations/directory/specialties/{id}': {post:operation('Operator edits specialty',savedDirectory,{body:specialtyInput,params:['id'],created:true})},
    '/operations/directory/doctors': {post:operation('Operator creates doctor profile',savedDirectory,{body:doctorInput,created:true})},
    '/operations/directory/doctors/{id}': {post:operation('Operator edits doctor profile',savedDirectory,{body:doctorInput,params:['id'],created:true})},
    '/operations/directory/doctors/{id}/photo': {post:uploadPhoto},
    '/operations/directory/slots': {post:operation('Provider administrator or operator creates slot',savedDirectory,{body:slotInput,created:true})},
    '/me/providers': {get:{...operation('List active providers',page(directoryProvider)),parameters:[...listParams,queryParam('q',string),queryParam('area',string),queryParam('type',providerType),queryParam('specialtyId',uuid)]}},
    '/me/providers/{providerId}': {get:operation('Provider profile',object({provider:directoryProvider,specialties:rows(directorySpecialty),doctors:rows(directoryDoctor)}),{params:['providerId']})},
    '/me/providers/{providerId}/specialties': {get:operation('Specialties with active doctors at the selected facility',page(directorySpecialty),{params:['providerId']})},
    '/me/providers/{providerId}/specialties/{specialtyId}/doctors': {get:{...operation('Doctors of this specialty at the selected facility',page(directoryDoctor)),parameters:[pathId('providerId'),pathId('specialtyId'),...listParams]}},
    '/me/providers/{providerId}/photo': {get:imageResponse('providerId')},
    '/me/specialties': {get:operation('List active specialties',page(directorySpecialty))},
    '/me/doctors': {get:{...operation('List active doctors',page(directoryDoctor)),parameters:[...listParams,queryParam('q',string),queryParam('providerId',uuid),queryParam('specialtyId',uuid)]}},
    '/me/doctors/{doctorUserId}': {get:{...operation('Doctor card at the selected facility',object({doctor:directoryDoctorDetail})),parameters:[pathId('doctorUserId'),{...queryParam('providerId',uuid),required:true},queryParam('specialtyId',uuid)]}},
    '/me/doctors/{doctorUserId}/photo': {get:imageResponse('doctorUserId')},
    '/health': { get: operation('API and database readiness', object({ status: { type: 'string', enum: ['ok'] } }), { public: true }) },
    '/auth/login': { get: { summary: 'Begin browser OIDC and PKCE sign-in', security: [], responses: { 302: { description: 'Redirect to the identity provider' }, ...errors },
      parameters: [{ name: 'mode', in: 'query', schema: { ...string, enum: ['individual', 'company', 'operations'] } },
        { name: 'stepup', in: 'query', schema: { ...string, enum: ['1'] } }] } },
    '/auth/options': { get: operation('List enabled alternate sign-in methods', object({ google: { type: 'boolean' } }), { public: true }) },
    '/auth/register': { get: { summary: 'Begin individual self-registration with the identity provider', security: [], responses: { 302: { description: 'Redirect to the registration form' }, ...errors } } },
    '/auth/recover': { get: { summary: 'Begin email-based password recovery with Keycloak', security: [], responses: { 302: { description: 'Redirect to the password recovery form' }, ...errors } } },
    '/auth/google': { get: { summary: 'Begin individual sign-in using Google through Keycloak', security: [], responses: { 302: { description: 'Redirect to the identity provider' }, ...errors } } },
    '/auth/callback': { get: { summary: 'Complete browser OIDC and set the session cookie', security: [], responses: { 302: { description: 'Redirect to the portal' }, ...errors } } },
    '/auth/logout': { post: operation('Clear the browser session', object({ signedOut: { type: 'boolean' } }), { created: true }) },
    '/auth/refresh': { post: operation('Refresh expired browser access token using HttpOnly refresh cookie', object({ refreshed: { type: 'boolean' } }), { public: true, created: true }) },
    '/auth/password': { get: { summary: 'Re-authenticate and change the password in Keycloak', security: [], responses: { 302: { description: 'Redirect to the identity provider' }, ...errors } } },
    '/auth/sessions': { get: { summary: 'Open the identity provider session console', security: [], responses: { 302: { description: 'Redirect to account security' }, ...errors } } },
    '/individuals/register': { post: operation('Register a verified individual (Gmail guest by default, or attach company code)', ref('Account'), { created: true }) },
    '/me/join-company': { post: operation('Activate a guest account immediately using a company join code or invitation token', object({ joined: { type: 'boolean' }, companyName: string }), { created: true, body: object({ companyCode: string }) }) },
    '/me': { get: operation('Get the current individual and active membership', object({ ...account,
      membership: { ...object({ id: uuid, companyId: uuid, joinedAt: date, company: object({ name: string, ...branding }) }), nullable: true },
    })) },
    '/company-requests': {
      get: operation('List your company requests', rows(ref('Company'))),
      post: operation('Request company registration', ref('Company'), { created: true, body: object({ name: { ...string, minLength: 2, maxLength: 120 } }) }),
    },
    '/me/account': { post: operation('Change the portal display name', object({ displayName: string }),
      { body: object({ displayName: { ...string, maxLength: 80 } }), created: true }) },
    '/me/support': {
      get: operation('List your support and data requests', rows(object(supportRequest))),
      post: operation('Submit a support or data request for review', object(supportRequest), { body: object(supportInput), created: true }),
    },
    '/operations/accounts': { get: { ...operation('Find platform accounts with operator MFA', rows(platformAccount)),
      parameters: [{ name: 'q', in: 'query', schema: { ...string, maxLength: 120 } }] } },
    '/operations/accounts/{id}/activate': { post: operation('Activate a guest user account and link it to an active company', platformAccount,
      { params: ['id'], body: object({ companyId: uuid, role: membershipRole }), created: true }) },
    '/operations/accounts/{id}/state': { post: operation('Suspend or reactivate a user account with recent operator MFA', platformAccount,
      { params: ['id'], body: object({ disabled: { type: 'boolean' } }), created: true }) },
    '/operations/accounts/{id}/role': { post: operation('Change platform role for another account with recent operator MFA', platformAccount,
      { params: ['id'], body: object({ platformRole: { ...string, enum: ['USER', 'OPERATOR'] } }), created: true }) },
    '/operations/accounts/{id}/limit': { post: operation('Set or clear per-user daily document and AI question limits', platformAccount,
      { params: ['id'], body: object({
        dailyDocumentLimit: { type: 'integer', minimum: 0, maximum: 1000, nullable: true },
        dailyQuestionLimit: { type: 'integer', minimum: 0, maximum: 1000, nullable: true },
      }), created: true }) },
    '/operations/policy': {
      get: operation('Read platform-wide defaults such as daily document and AI question limits',
        object({ defaultDailyDocumentLimit: count, defaultDailyQuestionLimit: count })),
      post: operation('Update platform-wide daily document and AI question limits',
        object({ defaultDailyDocumentLimit: count, defaultDailyQuestionLimit: count }), {
          created: true, body: object({
            defaultDailyDocumentLimit: { type: 'integer', minimum: 0, maximum: 1000 },
            defaultDailyQuestionLimit: { type: 'integer', minimum: 0, maximum: 1000 },
          }),
        }),
    },
    '/operations/companies': {
      get: operation('List all companies with member counts', rows(ref('Company'))),
      post: operation('Create and activate a company with its administrator', object({ company: ref('Company') }), { created: true }),
    },
    '/operations/companies/{companyId}': { get: operation('Inspect a company, its memberships, and pending invitations', object({ company: ref('Company') }), { params: ['companyId'] }) },
    '/operations/companies/{companyId}/members': { post: operation('Add or invite a member or administrator to a company', object({}), { params: ['companyId'], created: true }) },
    '/operations/companies/{companyId}/memberships/{membershipId}/end': { post: operation('End any membership in a company', ref('Membership'), { params: ['companyId', 'membershipId'], created: true }) },
    '/operations/models': {
      get: operation('List configured server OCR and mobile GGUF models', rows(object({ id: uuid, name: string, modelId: string }))),
      post: operation('Add a server OCR or mobile GGUF model', object({ id: uuid, name: string, modelId: string }), { created: true }),
    },
    '/operations/models/{id}/state': { post: operation('Enable, disable, or set default for a model', object({ id: uuid }), { params: ['id'], created: true }) },
    '/operations/models/{id}/key': { post: operation('Set or clear an encrypted API key for a server model', object({ id: uuid, hasApiKey: { type: 'boolean' } }), { params: ['id'], created: true }) },
    '/operations/models/{id}/delete': { post: operation('Delete a configured model', object({ deleted: { type: 'boolean' } }), { params: ['id'], created: true }) },
    '/operations/support': { get: operation('List requests for operators', rows(object({ ...supportRequest, user: object({ email }) }))) },
    '/operations/support/{id}/state': { post: operation('Change request status with recent operator MFA', object(supportRequest),
      { params: ['id'], body: object({ status: supportStatus }), created: true }) },
    '/operations/activity': { get: operation('List administrative events', rows(object({ ...eventItem.properties, actorId: uuid, resourceId: uuid }))) },
    '/operations/company-requests': { get: operation('List company requests and companies still waiting for an administrator', rows(ref('Company'))) },
    '/operations/companies/{companyId}/activate': { post: { ...operation('Activate a company and invite its first admin', issuedInvitation, { created: true, params: ['companyId'] }),
      requestBody: { required: false, content: json({ type: 'object', properties: { delivery } }) } } },
    '/company-workspace': { get: operation('List companies you administer', rows(object({ ...membership, company: ref('Company') }))) },
    '/companies/{companyId}/overview': { get: operation('Company membership metrics and administrative activity',
      object({ company: brandedCompany, active: count, ended: count, pending: count, activity: rows(eventItem) }), { params: ['companyId'] }) },
    '/companies/{companyId}/settings': { post: operation('Replace company branding and support settings with recent MFA', brandedCompany,
      { params: ['companyId'], body: { type: 'object', properties: branding }, created: true }) },
    '/companies/{companyId}/memberships': { get: operation('List company members', rows(object({ ...membership, user: object({ email }) })), { params: ['companyId'] }) },
    '/companies/{companyId}/invitations': {
      get: operation('List company member invitations', rows(object({ ...invitation, email })), { params: ['companyId'] }),
      post: operation('Issue a member invitation by email or return a one-time code with recent MFA', issuedInvitation, { params: ['companyId'], created: true, body: inviteRequest }),
    },
    '/companies/{companyId}/invitations/{invitationId}/revoke': { post: operation('Revoke a pending member invitation', ref('Invitation'),
      { params: ['companyId', 'invitationId'], created: true }) },
    '/invitations/accept': { post: operation('Accept your verified email invitation', ref('Membership'), {
      created: true, body: object({ token: { ...string, pattern: '^[A-Za-z0-9_-]{43}$' } }),
    }) },
    '/companies/{companyId}/join-code/rotate': { post: operation('Rotate the company registration join code', object({ id: uuid, joinCode: string }), { params: ['companyId'], created: true }) },
    '/operations/companies/{companyId}/join-code/rotate': { post: operation('Rotate a company registration join code as operator', object({ id: uuid, joinCode: string }), { params: ['companyId'], created: true }) },
    '/auth/verify-company-code': { post: operation('Verify a company registration code or invitation before creating an account', object({ valid: { type: 'boolean' }, companyName: string }), { public: true, created: true, body: object({ code: string }) }) },
    '/companies/{companyId}/memberships/{membershipId}/end': { post: operation('End a membership in your company', ref('Membership'), { params: ['companyId', 'membershipId'], created: true }) },
    '/me/medical-entries': {
      get: { ...operation('Read private timeline or archive', object({ items: rows(savedEntry), next: { ...uuid, nullable: true } })),
        parameters: [{ name: 'after', in: 'query', schema: uuid }, { name: 'q', in: 'query', schema: { ...string, maxLength: 120 } },
          { name: 'kind', in: 'query', schema: entry.properties.kind }, { name: 'archived', in: 'query', schema: { ...string, enum: ['1'] } }] },
      post: operation('Add a self-reported entry', savedEntry, { body: entry, created: true }),
    },
    '/me/medical-entries/{id}/edit': { post: operation('Correct an active entry with version checking', savedEntry,
      { params: ['id'], body: entryEdit, created: true }) },
    '/me/medical-entries/{id}/archive': { post: operation('Archive or restore an entry with version checking', savedEntry,
      { params: ['id'], body: object({ version, archived: { type: 'boolean' } }), created: true }) },
    '/me/medical-entries/export': { post: operation('Download own approved timeline after recent MFA', object({ exportedAt: date,
      entries: rows(savedEntry) }), { created: true }) },
    '/me/overview': { get: operation('Counts for the individual dashboard', object({ entries: totals, documents: totals, openTasks: count })) },
    '/me/activity': { get: operation('My recent account actions and emergency summary opens', rows(eventItem)) },
    '/me/tasks': { get: operation('Private appointment and follow-up lists', object({ open: rows(task), completed: rows(task) })),
      post: operation('Create a private appointment or follow-up', task, { body: object(taskInput), created: true }) },
    '/me/tasks/{id}/state': { post: operation('Complete or reopen a private follow-up', task, {
      params: ['id'], body: object({ completed: { type: 'boolean' } }), created: true,
    }) },
    '/me/documents/processing-options': { get: operation('List the processing options enabled for private uploads and the default AI review provider',
      object({ providers: rows(processingProvider), defaultProvider: processingProvider })) },
    '/me/mobile-models': { get: operation('List enabled on-device GGUF models for mobile', rows(object({ id: uuid, name: string, modelId: string }))) },
    '/me/ai-config': {
      get: operation('Read the user saved encrypted AI model configuration', object({ selectedModelId: { ...uuid, nullable: true }, hasPersonalKey: { type: 'boolean' }, usePersonalKey: { type: 'boolean' } })),
      post: operation('Save user preferred model or encrypted personal API key', object({ selectedModelId: { ...uuid, nullable: true }, hasPersonalKey: { type: 'boolean' }, usePersonalKey: { type: 'boolean' } }), {
        created: true,
        body: object({ selectedModelId: uuid, personalProvider: string, personalModelId: string, apiKey: string, clearApiKey: { type: 'boolean' }, usePersonalKey: { type: 'boolean' } }),
      }),
    },
    '/me/ai-questions': {
      get: operation('List patient Q&A history, saved AI config, and daily question quota', object({ items: rows(object({ id: uuid, question: string, answer: string })), quota: object({}) })),
      post: operation('Ask AI a question about submitted medical reports (5 free daily questions on platform model, or personal encrypted key)', object({ item: object({ id: uuid, answer: string }), quota: object({}) }), {
        created: true, body: object({ question: string, documentId: uuid, dependentId: uuid, aiModelId: uuid, usePersonalKey: { type: 'boolean' } }),
      }),
    },
    '/me/documents': {
      get: {...operation('List private documents and extraction drafts', rows(document)),parameters:[queryParam('providerId',uuid),queryParam('dependentId',uuid),queryParam('limit',{type:'integer',minimum:1,maximum:50,default:50})]},
      post: { ...operation('Upload a prescription or lab image', document, { created: true }),
        parameters: [{ name: 'kind', in: 'query', required: true, schema: { ...string, enum: ['PRESCRIPTION', 'LAB_REPORT'] } },
          { name: 'dependentId', in: 'query', schema: uuid, description: 'Optional owned family dependent; 404 if not owned. Omit for self.' },
          { name: 'provider', in: 'query', schema: processingProvider },
          { name: 'consent', in: 'query', description: 'Required when provider is OpenAI or Claude. Authorizes external processing of this image.',
            schema: { ...string, enum: ['1'] } }],
        requestBody: { required: true, content: { 'image/jpeg': { schema: { ...string, format: 'binary' } }, 'image/png': { schema: { ...string, format: 'binary' } }, 'application/pdf': { schema: { ...string, format: 'binary' } } } } },
    },
    '/me/documents/{id}/image': { get: { ...operation('Read a verified private source image or PDF', string, { params: ['id'] }), responses: {
      200: { description: 'Verified image or PDF', content: { 'image/jpeg': { schema: { ...string, format: 'binary' } }, 'application/pdf': { schema: { ...string, format: 'binary' } } } }, ...errors,
    } } },
    '/me/documents/{id}/reprocess': { post: operation('Switch or re-run document review processing mode (AI or manual) on patient request', document, {
      params: ['id'], created: true, body: object({ provider: processingProvider, consent: { type: 'boolean' } }),
    }) },
    '/me/extractions/{id}/approve': { post: operation('Approve corrected extracted entries', document, {
      params: ['id'], created: true, body: object({ version, rows: { ...rows(entry), minItems: 1, maxItems: 16 } }),
    }) },
    '/me/extractions/{id}/reject': { post: operation('Reject the current extraction draft', document, { params: ['id'], created: true, body: object({ version }) }) },
    '/me/emergency': {
      get: operation('Read the current printable emergency card', card),
      post: operation('Publish or rotate a consented emergency card with recent MFA', card, { created: true, body: emergencySelection }),
    },
    '/me/emergency/entries': { get: { ...operation('Search and page through eligible private emergency choices',
      object({ items: rows(savedEntry), next: { ...uuid, nullable: true } })),
      parameters: [{ name: 'after', in: 'query', schema: uuid }, { name: 'q', in: 'query', schema: { ...string, maxLength: 120 } }] } },
    '/me/emergency/revoke': { post: operation('Immediately revoke the emergency link', card, { created: true }) },
    '/emergency/lookup': { post: operation('Open just the consented emergency summary', object({ summary, publishedAt: date }), {
      public: true, created: true, body: object({ token: tokenPattern }),
    }) },
    '/me/lab-trends': { get: operation('Grouped numeric lab trends across approved lab results', object({ series: rows(object({ testName: string })) })) },
    '/me/drug-interactions': { post: operation('Check drug and allergy interactions using deterministic rules and Gemini AI', object({ warnings: rows(object({})), summary: string }), { created: true }) },
    '/me/clinic-qr': {
      get: operation('Inspect active permanent printable patient clinic QR code', object({ active: { type: 'boolean' }, permanent: { type: 'boolean' } })),
      post: operation('Create or rotate permanent printable patient clinic QR code', object({ active: { type: 'boolean' }, permanent: { type: 'boolean' }, token: string, expiresAt: { ...date, nullable: true } }), { created: true }),
    },
    '/me/clinic-qr/revoke': { post: operation('Revoke active permanent patient clinic QR code', object({ revoked: { type: 'boolean' } }), { created: true }) },
    '/doctor/clinic-qr/open': { post: operation('Open a patient medical summary using their permanent clinic QR token', object({ patient: object({}), summary: object({}) }), { created: true }) },
    '/doctor/patients/{id}/drug-interactions': { post: operation('Check drug and allergy interactions for a patient before prescribing', object({ warnings: rows(object({})), summary: string }), { params: ['id'], created: true }) },
    '/me/notifications': { get: operation('List in-app notifications, unread count, and upcoming 48h reminders', object({ items: rows(object({})), unreadCount: count, upcomingTasks: rows(task) })) },
    '/me/notifications/{id}/read': { post: operation('Mark a notification as read', object({ ok: { type: 'boolean' } }), { params: ['id'], created: true }) },
    '/me/notifications/read-all': { post: operation('Mark all notifications as read', object({ ok: { type: 'boolean' } }), { created: true }) },
    '/me/doctors-directory': { get: operation('List active hospitals and optional doctors available for patient review requests', object({ hospitals: rows(object({})), doctors: rows(object({})) })) },
    '/me/review-requests': {
      get: operation('List patient prescription review requests sent to company Call Center or optional Doctor', rows(object({ id: uuid, title: string, target: string, status: string }))),
      post: operation('Submit a prescription or lab report for Company Call Center review or optional Doctor review', object({ id: uuid, status: string }), { created: true }),
    },
    '/call-center/workspace': { get: operation('Call Center agent review queue with AI initial drafts and company memberships', object({ memberships: rows(object({})), items: rows(object({})) })) },
    '/call-center/reviews/{id}/document': { get: operation('Stream the prescription image or PDF for a Call Center review request', string, { params: ['id'] }) },
    '/call-center/reviews/{id}/decide': { post: operation('Update review status, add Call Center verification notes, or refer to an optional Doctor', object({ id: uuid, status: string }), { params: ['id'], created: true }) },
    '/doctor/review-requests': { get: operation('List optional patient review requests and Call Center referrals for a Doctor', rows(object({ id: uuid }))) },
    '/doctor/review-requests/{id}/document': { get: operation('Stream the prescription image or PDF for an optional Doctor review request', string, { params: ['id'] }) },
    '/doctor/review-requests/{id}/respond': { post: operation('Submit a Doctor medical response on an optional review request', object({ id: uuid, status: string }), { params: ['id'], created: true }) },
    '/me/dependents': {
      get: operation('List family dependents and their emergency card status', rows(object({ id: uuid, fullName: string }))),
      post: operation('Add a family dependent profile', object({ id: uuid, fullName: string }), { created: true }),
    },
    '/me/dependents/{id}/emergency': { post: operation('Publish or rotate an independent emergency QR card for a family dependent', object({ id: uuid, url: string }), { params: ['id'], created: true }) },
    '/me/medical-summary-report': { get: operation('Structured bilingual printable medical summary report', object({ generatedAt: date, patient: object({}), sections: object({}) })) },
    '/operations/analytics': { get: operation('Platform KPIs, 7-day activity trends, and AI model usage breakdown', object({ totals: object({}), last7Days: rows(object({})) })) },
  },
};
