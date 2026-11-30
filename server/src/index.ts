import {DurableObject} from 'cloudflare:workers';
import {connect} from 'cloudflare:sockets';
import {connect as nodeTlsConnect} from 'node:tls';
import {connect as nodeNetConnect} from 'node:net';
import {Hono} from 'hono';
import {cors} from 'hono/cors';
import {sign,verify} from 'hono/jwt';
import {MongoClient,ObjectId,Db} from 'mongodb';
import bcrypt from 'bcryptjs';
type Env={Bindings:{MONGODB_URI:string;JWT_SECRET:string;ALLOWED_ORIGIN?:string;AI:{run:(model:string,input:any)=>Promise<any>};DB?:Db;MONGODB_CONNECTION:DurableObjectNamespace<DoctorConnectDatabase>}};
const app=new Hono<Env>();
async function database(e:Env['Bindings']){if(!e.DB)throw Error('Database binding is unavailable.');return e.DB;}
const err=(c:any,s:number,error:string)=>c.json({error},s),emailOk=(v:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),oid=(v:string)=>ObjectId.isValid(v)?new ObjectId(v):null;
app.use('*',async(c,n)=>cors({origin:c.env.ALLOWED_ORIGIN||'*',allowMethods:['GET','POST','PUT','DELETE','OPTIONS'],allowHeaders:['Content-Type','Authorization']})(c,n));
const protect=async(c:any,n:any)=>{const h=c.req.header('Authorization')||'';if(!h.startsWith('Bearer '))return err(c,401,'Please sign in.');try{const secret=c.env.JWT_SECRET;if(!secret)throw new Error('JWT_SECRET binding is missing');const u=await verify(h.slice(7),secret,'HS256');if(!u.sub)throw new Error('JWT subject is missing');c.set('user',u);await n()}catch(error){console.error('DoctorConnect JWT verification failed',JSON.stringify({name:error instanceof Error?error.name:'UnknownError',message:error instanceof Error?error.message:String(error),secretConfigured:Boolean(c.env.JWT_SECRET),secretLength:typeof c.env.JWT_SECRET==='string'?c.env.JWT_SECRET.length:0}));return err(c,401,'Session expired or invalid. Please sign in again.')}};
const token=async(c:any,u:any)=>sign({sub:u._id.toString(),name:u.name,email:u.email,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+604800},c.env.JWT_SECRET,'HS256');
app.get('/health/jwt',async c=>{try{const secret=c.env.JWT_SECRET;if(!secret)return c.json({status:'error',jwtSecretConfigured:false,roundTrip:false},500);const now=Math.floor(Date.now()/1000);const testToken=await sign({sub:'doctorconnect-health-check',iat:now,exp:now+60},secret);const payload=await verify(testToken,secret,'HS256');return c.json({status:'ok',jwtSecretConfigured:true,roundTrip:payload.sub==='doctorconnect-health-check'})}catch(error){console.error('DoctorConnect JWT self-test failed',error instanceof Error?error.message:String(error));return c.json({status:'error',jwtSecretConfigured:Boolean(c.env.JWT_SECRET),roundTrip:false},500)}});
app.get('/health',c=>c.json({status:'ok',service:'DoctorConnect AI API',runtime:'Cloudflare Workers'}));
app.get('/health/db',async c=>{try{const db=await database(c.env);await db.command({ping:1});return c.json({status:'ok',database:'connected',name:'MongoDB Atlas'})}catch(e){console.error('MongoDB health check failed',e);return err(c,503,'MongoDB connection failed. Check Cloudflare Worker logs for details.')}});
app.post('/api/auth/signup',async c=>{try{const b=await c.req.json(),name=String(b.name||'').trim(),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||'');if(name.length<2||name.length>70||!emailOk(email)||password.length<8||password.length>72)return err(c,400,'Enter a valid name, email and password (8–72 characters).');const users=(await database(c.env)).collection('users');if(await users.findOne({email}))return err(c,409,'An account with this email already exists.');const doc={name,email,passwordHash:await bcrypt.hash(password,12),createdAt:new Date()};const r=await users.insertOne(doc),u={...doc,_id:r.insertedId};return c.json({token:await token(c,u),user:{id:r.insertedId.toString(),name,email}},201)}catch(e){console.error(e);return err(c,500,'Could not create account. Check database configuration.')}});
app.post('/api/auth/login',async c=>{try{const b=await c.req.json(),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||'');if(!emailOk(email)||!password)return err(c,400,'Enter your email and password.');const u=await(await database(c.env)).collection('users').findOne({email});if(!u||!await bcrypt.compare(password,u.passwordHash))return err(c,401,'Email or password is incorrect.');return c.json({token:await token(c,u),user:{id:u._id.toString(),name:u.name,email:u.email}})}catch(e){console.error(e);return err(c,500,'Could not sign in.')}});
app.get('/api/auth/me',protect,c=>{const u=c.get('user');return c.json({user:{id:u.sub,name:u.name,email:u.email}})});
app.get('/api/doctors',async c=>{try{const q=String(c.req.query('q')||'').slice(0,80),filter=q?{$or:['name','specialty','location'].map(k=>({[k]:{$regex:q,$options:'i'}}))}:{};const doctors=await(await database(c.env)).collection('doctors').find(filter).sort({name:1}).limit(100).toArray();return c.json({doctors:doctors.map(d=>({...d,_id:d._id.toString()}))})}catch(e){console.error(e);return err(c,500,'Could not load doctors.')}});
function doctorInput(b:any){const d={name:String(b.name||'').trim(),specialty:String(b.specialty||'').trim(),location:String(b.location||'').trim(),bio:String(b.bio||'').trim(),experience:Number(b.experience),fee:Number(b.fee)};if(d.name.length<3||d.name.length>100||d.specialty.length<3||d.specialty.length>60||d.location.length<2||d.location.length>80||d.bio.length<5||d.bio.length>500||!Number.isInteger(d.experience)||d.experience<0||d.experience>60||!Number.isFinite(d.fee)||d.fee<0||d.fee>1000000)throw Error('Check doctor name, specialty, city, bio, experience and fee.');return d}
app.post('/api/doctors',protect,async c=>{try{const d=doctorInput(await c.req.json()),r=await(await database(c.env)).collection('doctors').insertOne({...d,createdBy:c.get('user').sub,createdAt:new Date()});return c.json({doctor:{...d,_id:r.insertedId.toString()}},201)}catch(e){return err(c,400,e instanceof Error?e.message:'Invalid doctor details.')}});
app.put('/api/doctors/:id',protect,async c=>{try{const id=oid(c.req.param('id'));if(!id)return err(c,400,'Invalid doctor ID.');const d=doctorInput(await c.req.json()),r=await(await database(c.env)).collection('doctors').findOneAndUpdate({_id:id},{$set:{...d,updatedAt:new Date()}},{returnDocument:'after'});if(!r)return err(c,404,'Doctor not found.');return c.json({doctor:{...r,_id:r._id.toString()}})}catch(e){return err(c,400,e instanceof Error?e.message:'Invalid doctor details.')}});
app.delete('/api/doctors/:id',protect,async c=>{try{const id=oid(c.req.param('id'));if(!id)return err(c,400,'Invalid doctor ID.');const r=await(await database(c.env)).collection('doctors').deleteOne({_id:id});return r.deletedCount?c.json({message:'Doctor deleted.'}):err(c,404,'Doctor not found.')}catch{return err(c,500,'Could not delete doctor.')}});
function appointmentInput(b:any){const d={doctorId:String(b.doctorId||''),date:String(b.date||''),time:String(b.time||''),reason:String(b.reason||'').trim()};if(!oid(d.doctorId)||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)||d.reason.length<5||d.reason.length>500)throw Error('Choose a valid doctor, date, time and reason (5–500 characters).');if(d.date<new Date().toISOString().slice(0,10))throw Error('Appointment date cannot be in the past.');return d}
app.get('/api/appointments',protect,async c=>{try{const rows=await(await database(c.env)).collection('appointments').aggregate([{$match:{userId:c.get('user').sub}},{$sort:{date:1,time:1}},{$limit:100},{$addFields:{doctorObjectId:{$toObjectId:'$doctorId'}}},{$lookup:{from:'doctors',localField:'doctorObjectId',foreignField:'_id',as:'doctorInfo'}}]).toArray();return c.json({appointments:rows.map(a=>({...a,_id:a._id.toString(),doctor:a.doctorInfo?.[0]?{name:a.doctorInfo[0].name,specialty:a.doctorInfo[0].specialty}:null,doctorInfo:undefined,doctorObjectId:undefined}))})}catch(e){console.error(e);return err(c,500,'Could not load appointments.')}});
app.post('/api/appointments',protect,async c=>{try{const d=appointmentInput(await c.req.json()),db=await database(c.env);if(!await db.collection('doctors').findOne({_id:oid(d.doctorId)}))return err(c,404,'Doctor not found.');const doc={...d,userId:c.get('user').sub,status:'pending',createdAt:new Date()},r=await db.collection('appointments').insertOne(doc);return c.json({appointment:{...doc,_id:r.insertedId.toString()}},201)}catch(e){return err(c,400,e instanceof Error?e.message:'Invalid appointment.')}});
app.put('/api/appointments/:id',protect,async c=>{try{const id=oid(c.req.param('id'));if(!id)return err(c,400,'Invalid appointment ID.');const d=appointmentInput(await c.req.json()),db=await database(c.env);if(!await db.collection('doctors').findOne({_id:oid(d.doctorId)}))return err(c,404,'Doctor not found.');const r=await db.collection('appointments').findOneAndUpdate({_id:id,userId:c.get('user').sub},{$set:{...d,updatedAt:new Date()}},{returnDocument:'after'});return r?c.json({appointment:{...r,_id:r._id.toString()}}):err(c,404,'Appointment not found.')}catch(e){return err(c,400,e instanceof Error?e.message:'Invalid appointment.')}});
app.delete('/api/appointments/:id',protect,async c=>{try{const id=oid(c.req.param('id'));if(!id)return err(c,400,'Invalid appointment ID.');const r=await(await database(c.env)).collection('appointments').deleteOne({_id:id,userId:c.get('user').sub});return r.deletedCount?c.json({message:'Appointment deleted.'}):err(c,404,'Appointment not found.')}catch{return err(c,500,'Could not delete appointment.')}});
app.post('/api/ai/specialty',protect,async c=>{try{const symptoms=String((await c.req.json()).symptoms||'').trim();if(symptoms.length<8||symptoms.length>1200)return err(c,400,'Describe your concern in 8–1200 characters.');const out=await c.env.AI.run('@cf/meta/llama-3.1-8b-instruct',{messages:[{role:'system',content:'You are a cautious healthcare navigation assistant, not a doctor. Never diagnose or prescribe. Suggest one or two medical specialties to consider and explain briefly. For chest pain, difficulty breathing, stroke signs, severe bleeding, fainting or possible emergency, advise immediate emergency care first. Keep under 150 words and state that clinician assessment is needed.'},{role:'user',content:symptoms}],max_tokens:240,temperature:0.2});return c.json({guidance:String(out?.response||'Please consult a qualified healthcare professional.'),disclaimer:'General information only; not a diagnosis or treatment recommendation.'})}catch(e){console.error(e);return err(c,503,'AI guidance is temporarily unavailable. Please seek professional advice.')}});
app.notFound(c=>err(c,404,'Route not found.'));
app.onError((e,c)=>{console.error(e);return err(c,500,'Unexpected server error.')});
export class DoctorConnectDatabase extends DurableObject<Env['Bindings']> {
  private client: MongoClient;

  constructor(ctx: DurableObjectState, env: Env['Bindings']) {
    super(ctx, env);
    this.client = new MongoClient(env.MONGODB_URI, {
      maxPoolSize: 1,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 10000,
      maxIdleTimeMS: 20000
    });

    // Temporary diagnostics: capture the driver's real server discovery and
    // heartbeat failures without logging connection strings or credentials.
    this.client.on('serverHeartbeatFailed', (event: any) => {
      const failure = event.failure;
      console.error('MongoDB heartbeat failed', JSON.stringify({
        connectionId: String(event.connectionId || ''),
        duration: event.duration,
        failureName: failure?.name || null,
        failureMessage: failure?.message || null,
        failureCode: failure?.code || null
      }));
    });

    this.client.on('serverDescriptionChanged', (event: any) => {
      const error = event.newDescription?.error;
      console.error('MongoDB server description changed', JSON.stringify({
        address: String(event.address || ''),
        previousType: event.previousDescription?.type || null,
        newType: event.newDescription?.type || null,
        errorName: error?.name || null,
        errorMessage: error?.message || null
      }));
    });

    this.client.on('topologyDescriptionChanged', (event: any) => {
      console.error('MongoDB topology changed', JSON.stringify({
        previousType: event.previousDescription?.type || null,
        newType: event.newDescription?.type || null,
        servers: Array.from(event.newDescription?.servers?.entries?.() || []).map(
          ([address, server]: [string, any]) => ({
            address,
            type: server.type,
            errorName: server.error?.name || null,
            errorMessage: server.error?.message || null
          })
        )
      }));
    });
  }

  async fetch(request: Request): Promise<Response> {
    try {
      await this.client.connect();
      const bindings = {...this.env, DB: this.client.db('DoctorConnect')};
      return await app.fetch(request, bindings);
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      const cause = err.cause instanceof Error ? err.cause.message : String(err.cause || '');
      const topology = (err as any).reason;
      const serverDetails = topology?.servers
        ? Array.from(topology.servers.entries()).map(([address, server]: [string, any]) => ({
            address,
            type: server.type,
            error: server.error?.message || server.error?.name || null,
            roundTripTime: server.roundTripTime
          }))
        : [];
      const diagnostics = {
        name: err.name,
        message: err.message,
        cause,
        topologyType: topology?.constructor?.name || null,
        serverDetails
      };
      console.error('DoctorConnect MongoDB connection failed', JSON.stringify(diagnostics));
      return Response.json({
        error: 'Database connection failed.',
        diagnostics
      }, {status: 503});
    }
  }
}

export default {
  async fetch(request: Request, env: Env['Bindings']): Promise<Response> {
    const diagnosticUrl = new URL(request.url);

    // Temporary Node.js TCP diagnostic: isolate Node net connectivity from TLS.
    if (request.method === 'GET' && diagnosticUrl.pathname === '/health/node-tcp') {
      const hosts = [
        'ac-wehreal-shard-00-00.luahet0.mongodb.net',
        'ac-wehreal-shard-00-01.luahet0.mongodb.net',
        'ac-wehreal-shard-00-02.luahet0.mongodb.net'
      ];
      const tests = await Promise.all(hosts.map((hostname) => new Promise((resolve) => {
        let settled = false;
        let socket: any;
        const finish = (result: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { socket?.destroy(); } catch {}
          resolve({hostname, port: 27017, ...result});
        };
        const timer = setTimeout(() => finish({connected: false, error: 'Node TCP connection timed out after 7 seconds'}), 7000);
        try {
          socket = nodeNetConnect({host: hostname, port: 27017});
          socket.once('connect', () => finish({connected: true}));
          socket.once('error', (error: any) => finish({
            connected: false,
            errorName: error?.name || null,
            errorCode: error?.code || null,
            error: error?.message || String(error)
          }));
        } catch (error) {
          finish({connected: false, errorName: error instanceof Error ? error.name : null, error: error instanceof Error ? error.message : String(error)});
        }
      })));
      return Response.json({test: 'Atlas Node.js TCP connection', tests});
    }

    // Temporary Node.js TLS diagnostic: exercise the same Node TLS API used by the MongoDB driver.
    if (request.method === 'GET' && diagnosticUrl.pathname === '/health/node-tls') {
      const hosts = [
        'ac-wehreal-shard-00-00.luahet0.mongodb.net',
        'ac-wehreal-shard-00-01.luahet0.mongodb.net',
        'ac-wehreal-shard-00-02.luahet0.mongodb.net'
      ];
      const tests = await Promise.all(hosts.map((hostname) => new Promise((resolve) => {
        let settled = false;
        const finish = (result: any, socket?: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { socket?.destroy(); } catch {}
          resolve({hostname, port: 27017, ...result});
        };
        const timer = setTimeout(() => finish({tlsConnected: false, error: 'Node TLS connection timed out after 7 seconds'}, socket), 7000);
        let socket: any;
        try {
          socket = nodeTlsConnect({
            host: hostname,
            port: 27017,
            servername: hostname,
            rejectUnauthorized: true
          });
          socket.once('secureConnect', () => finish({
            tlsConnected: true,
            authorized: socket.authorized,
            authorizationError: socket.authorizationError || null,
            protocol: socket.getProtocol?.() || null
          }, socket));
          socket.once('error', (error: any) => finish({
            tlsConnected: false,
            errorName: error?.name || null,
            errorCode: error?.code || null,
            error: error?.message || String(error)
          }, socket));
        } catch (error) {
          finish({
            tlsConnected: false,
            errorName: error instanceof Error ? error.name : null,
            error: error instanceof Error ? error.message : String(error)
          }, socket);
        }
      })));
      return Response.json({test: 'Atlas Node.js TLS handshake', tests});
    }

    // Temporary TLS diagnostic: verify Atlas TLS handshake independently of the MongoDB driver.
    if (request.method === 'GET' && diagnosticUrl.pathname === '/health/tls') {
      const hosts = [
        'ac-wehreal-shard-00-00.luahet0.mongodb.net',
        'ac-wehreal-shard-00-01.luahet0.mongodb.net',
        'ac-wehreal-shard-00-02.luahet0.mongodb.net'
      ];
      const tests = await Promise.all(hosts.map(async (hostname) => {
        let socket: ReturnType<typeof connect> | undefined;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          socket = connect({hostname, port: 27017, secureTransport: 'on'});
          await Promise.race([
            socket.opened,
            new Promise((_, reject) => {
              timeout = setTimeout(() => reject(new Error('TLS connection timed out after 7 seconds')), 7000);
            })
          ]);
          return {hostname, port: 27017, tlsConnected: true};
        } catch (error) {
          return {hostname, port: 27017, tlsConnected: false, error: error instanceof Error ? error.message : String(error)};
        } finally {
          if (timeout) clearTimeout(timeout);
          try { socket?.close(); } catch {}
        }
      }));
      return Response.json({test: 'Atlas TLS handshake', tests});
    }

    // Temporary network diagnostic: test TCP reachability to Atlas without MongoDB auth.
    if (request.method === 'GET' && diagnosticUrl.pathname === '/health/tcp') {
      const hosts = [
        'ac-wehreal-shard-00-00.luahet0.mongodb.net',
        'ac-wehreal-shard-00-01.luahet0.mongodb.net',
        'ac-wehreal-shard-00-02.luahet0.mongodb.net'
      ];
      const tests = await Promise.all(hosts.map(async (hostname) => {
        let socket: ReturnType<typeof connect> | undefined;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          socket = connect({hostname, port: 27017});
          await Promise.race([
            socket.opened,
            new Promise((_, reject) => {
              timeout = setTimeout(() => reject(new Error('TCP connection timed out after 5 seconds')), 5000);
            })
          ]);
          return {hostname, port: 27017, connected: true};
        } catch (error) {
          return {hostname, port: 27017, connected: false, error: error instanceof Error ? error.message : String(error)};
        } finally {
          if (timeout) clearTimeout(timeout);
          try { socket?.close(); } catch {}
        }
      }));
      return Response.json({test: 'Atlas TCP reachability', tests});
    }
    // Answer browser CORS preflight requests at the Worker edge. These requests
    // do not need a MongoDB connection and must not wake the database Durable Object.
    if (request.method === 'OPTIONS') {
      const origin = request.headers.get('Origin');
      const allowedOrigin = env.ALLOWED_ORIGIN || '*';
      const headers = new Headers({
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin'
      });
      if (allowedOrigin === '*' || origin === allowedOrigin) {
        headers.set('Access-Control-Allow-Origin', allowedOrigin === '*' ? '*' : allowedOrigin);
      }
      return new Response(null, { status: 204, headers });
    }

    // Keep the basic health endpoint independent of MongoDB so it can
    // confirm that the Worker itself is deployed and responding.
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return Response.json({
        status: 'ok',
        service: 'DoctorConnect AI API',
        runtime: 'Cloudflare Workers'
      });
    }

    // All database-backed routes, including /health/db, run through the
    // Durable Object that owns the MongoDB client connection.
    const id = env.MONGODB_CONNECTION.idFromName('doctorconnect-mongodb');
    const stub = env.MONGODB_CONNECTION.get(id, { locationHint: 'apac' });
    return stub.fetch(request);
  }
};
