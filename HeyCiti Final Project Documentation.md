# **Final Project SDEV 3310**

## **1\. Client-Server Architecture**

### **Describe your project's client and server components and how they communicate.**

HeyCiti’s architecture is a client-server application with a modular monolith backend. The application is split into two components that live in one repository: the React frontend and the backend Express server. Each of these is its own deployable unit, containing its own dependencies via a package.json file and its own build specifications. The Express server is considered modular because it is composed of different modules, such as middleware, utils, services, and routes, organized in their own folders. It is considered a monolith because all of these modules deploy as a single unit within the Express back-end server, rather than separately. None are their own deployable units. The backend server and all of its modules also share the same database.

The architecture was evident during the Railway deployment, when the client and server applications were deployed as separate units that communicate via a REST API. The client sends HTTP requests to the servers’ /api endpoints and receives JSON in response. The [api.js](http://api.js) module holds the server's base URL and a fetch wrapper that adds the JSON header and, for signed-in users, the user's JWT in the Authorization header. The server is stateless between requests. This means it checks the token on each protected route, such as when saving events and preferences, and identifies users from it.  The client never has to handle API keys or database connections, since the server is the only one that talks to the other APIs and the database. 

### **Explain what would need to change on one side if you swapped out the other, and whether your design makes that easy or hard.**

Swapping the client is easy because a new client can make the same requests to the API. Swapping the server is more difficult because an exact contract needs to be maintained and followed; compared to the client, you would just need to change the API variable set in the client's environment variables. With the server, most requests are made via the Ticketmaster API, which makes the server swap criteria more critical. With that being said, I would say the design of my application does not make a front-end swap difficult, but it does make a server swap require a bit more caution. 

### **Identify one place where your client and server are more tightly coupled than they should be.**

An example in which my client and server are more tightly coupled is when using the save event resource. When a user saves an event, the client sends the server the entire event object, and the server writes those fields directly into the events and venues tables. As a result, the client must know the database structure. Making any changes to the database schema could break the client.

## **2\. Service Decomposition** 

### **Describe how your backend is broken into services/modules/layers and why you drew the boundaries where you did.**

My backend is a modular monolith that is composed of different modules such as: 

- [Index.js](http://Index.js), the entry point   
- Routes  
- Middleware   
- Services   
- Utilities   
- Database 

I drew the boundary this way because it keeps my code organized and my logic separate, making it easier to find specific code or features. It also makes testing easier because logic lives in its designated services. Keeping everything in one deployable component made maintaining my project as a solo developer more manageable. 

### **Identify one responsibility that could live in a different module, and explain your reasoning either way.**

One responsibility that could be moved to a different module is authentication. The authentication service provides many features, such as logins, signups, and Google sign-ups. Separating this would allow the auth service to issue JWTs, while the rest of the backend acts as middleware to verify them. Splitting it this way makes the application more of a microservices architecture. I avoided this type of architecture for my project because the application is simple. The fact that I am also developing this solo makes it easier to manage a client-server architecture with a modular, monolithic backend. 

## **3\. State Management: Stateful vs. Stateless API Design**

### **Explain which parts of your API are stateless and how each request carries what it needs.**

My whole final project's REST API is stateless.

- **Sign-in requests:** these carry the user's JWT in the Authorization header.  
- **Event search:** this carries everything in the query string, such as location, category, keyword, dates, etc. 

The client always holds its own state.

### **Identify anywhere your system maintains state and the tradeoff you made.**

My application's persistent data lives in Supabase. The server also keeps some things in memory, such as Ticketmaster API request spacing, the search cache, and metric counters. The biggest tradeoff I made was simplicity over scalability. For the sake of this project, I kept things as manageable as possible for me as a solo developer. 

## **4\. REST API & Resource Design**

### **List your core resources and the naming/URL structure you chose.**

| Resource | Endpoints |
| :---- | :---- |
| Events | /api/events/search, /api/events/:id |
| Saved events | /api/events/saved, /api/events/saved/:eventId |
| Auth | /api/auth/register, /api/auth/login, /api/auth/google, /api/auth/forgot-password, /api/auth/reset-password |
| Preferences | /api/onboarding/preferences |

### **Identify one resource you'd redesign and why.**

I would redesign the resource saves events. Whenever a user saves an event, it belongs to that user, but it is placed under events. This causes a collision with the event endpoints that use event IDs to find single events. It would be better to move these saved user events to a specific endpoint more closely associated with their account. This creates a cleaner separation between events and user saved events.

### **Explain how your design supports the operations your client needs.**

My design supports the operations my clients need by providing each feature with its own endpoints that clients can use to browse events, view events, create an account, save events, and save preferences. A clearer example would be the single search endpoint that lists all the events shown in the application. The client will send the location, dates, and categories in the request URL so that the same endpoint can handle other operations. 

## **5\. HTTP Methods, CRUD & Response Design**

### **Map your CRUD operations to HTTP methods, noting departures from the typical mapping.**

| CRUD | HTTP method | Endpoints |
| :---- | :---- | :---- |
| Create | POST | POST /api/auth/register, POST /api/events/saved |
| Read | GET | GET /api/events/search, GET /api/events/:id, GET /api/events/saved, GET /api/onboarding/preferences |
| Update | POST | POST /api/onboarding/preferences, POST /api/auth/reset-password |
| Delete | DELETE | DELETE /api/events/saved/:eventId, DELETE /api/events/saved (bulk) |

Departures from typical mapping: 

- POST instead of PUT for updates: When a user updates their preferences, it is done via POST; however, PUT is the standard way to update and replace resources. The only reason I did this was that the first save creates the preferences.

### **Explain how your API distinguishes categories of success/failure**

- Success: 2xx, meaning that the client request was a success   
- Client error: 4xx, meaning something went wrong on the client's end, and they are able to fix it on their end, such as invalid input  
- Server error: 5xx, meaning something with the server failed, such as the database connection or Ticketmaster API outage

On the client, apiFetch checks whether a response succeeded. If not, an error is thrown carrying the server's message and status code, so each page knows how to respond. 

### **Identify one operation where getting this right (or wrong, then fixed) changed client behavior.**

One operation that I think I got right from the beginning is handling the loading of saved events. A user must have an account and be signed in to save an event, so if their token expires, the server returns a 401 or 403 code that will read as a user being signed out. Without this, a user can appear to be still signed in but have no event-saving functionality. 

## **6\. API Specification & Documentation**

### **Describe how your API is documented and whether it's generated or maintained separately.**

The API is documented in a README file and is committed and pushed to a GitHub repo. The README is generated via Claude Code and is updated every time changes are made to the API or the overall function of the application.

## **7\. Synchronous vs. Asynchronous API Design**

### **Identify one sync and one async (or should-be-async) endpoint, and your reasoning.**

- **Sync:** GET /api/events/search: This endpoint waits for Ticketmaster to respond; until it does, the JSON response is not sent. I set this to sync because the user will need to wait for the page to show results to see events; therefore, the client needs the results in that response.   
- **Async:** services/[cleanup.js](http://cleanup.js)   
  - This is not an endpoint but a service that uses async. It repeats every 24 hours with no request trigger and no client waiting on it while it removes old events. This is a good async operation because it is not tied to a user's requests, so making a user wait would be an unnecessary slowdown. 

### **Explain what would break if this choice were reversed.**

If these were reversed, a user might never see the events load on the client, or they might take too long to load because the server responds before the results are ready.  With the cleanup, the application would slow down because it would have to run during user requests, so users would have to wait while old events were being removed.

### **If everything is synchronous, explain what feature would force async.**

All of my endpoints are synchronous. My cleanup service uses async, but it is not an endpoint. A feature that would force async would be an event reminder, a new feature that I would implement, that notifies users the day before the event they had saved. These emails would need to go out on a schedule with no user request to respond to.

## **8\. API Testing & Conformance**

### **Describe your testing strategy: unit vs. integration, and why.**

My main testing strategy is unit tests with Jest. These tests verify a piece of logic using sample data and confirm the expected behavior. I chose to use unit tests because they are fast and don't require real keys or values, so they can run in my GitHub Actions on push. I do not have integration tests yet. 

### **Explain how you verified conformance to your documented contract.**

I verified conformance with my documented contract by writing Jest unit tests that check my code against the rules in the README. An example would be a test that checks whether a password follows a certain format. These tests also run automatically on GitHub Actions with every push, and if a push does not align with the rules specified in the README, the build fails.

### **Identify one bug your tests caught, or a known gap in coverage.**

One of my Jest tests caught a pricing format issue with free events. When Ticketmaster returned free events with a price of 0, my Ticketmaster service was setting that price to null, making free events appear to have no price. A boundary test checking for pricing with value 0 stayed 0 and caught the bug. I fixed this issue by changing \|\|null to  ??null. This way, only missing values are replaced. 

## **9\. Real-World Grounding & Lessons Learned**

### **Connect one design decision to a real production concern (security, versioning, backward compatibility, rate limiting, scaling).**

A production issue that I ran across was Ticketmaster's rate limits. My application's event dashboard sends multiple event search requests at once to display them to the user; however, Ticketmaster has a rate limit of 5 API calls per second, which causes long load times or event failures to load. My Ticketmaster calls all go through a single service, so it was easy to go back and make the necessary changes to resolve this issue. This was fixed by implementing logic to space Ticketmaster calls apart, avoiding the rate-limit issue.

### **Reflect on what you'd do differently rebuilding the API layer today.**

If I built the API layer differently, I would use an actual spec generator, such as OpenAPI, so that all my documentation and tests can be generated from a single source, rather than being manually updated in a README file. This also saves me a lot of time, so it’s a change worth making. I would also change the HTTP method used when users edit their preferences to PUT instead of POST, since PUT is the more standard way to update resources. 

### **State where you used AI tools, and confirm you can defend every decision above without AI help.**

I used AI, specifically Claude Code, to help me write code and tests and debug issues in my application. While I used AI to help me with certain portions of my project, I can confirm that I gave the LLM the overall direction and vision of the project. For example, I knew I wanted the architecture to be client-server and my backend to be a monolith composed of distinct modules, so the structure would be organized and manageable for a solo developer. I also determined the endpoints users would need to satisfy client operations. The tech stack was also my choice. I knew I wanted to use React for my front end, Express for my server and routing, and Supabase for my database. Claude Code really came in handy when it came to writing code to meet assignment deadlines and conduct testing, which helped me find bugs I might never have found on my own. Claude Code also helped with checking my implementations to ensure everything is accurate and matches the README.

### 