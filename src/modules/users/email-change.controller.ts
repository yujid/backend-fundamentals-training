import {
  Controller,
  Get,
  Body,
  Param,
  Header,
  HttpCode,
  Post,
} from '@nestjs/common';
import {
  ApiExcludeEndpoint,
  ApiOkResponse,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { userIdPattern } from '@/core/http/access-rule';
import { loadConfirmationPage } from '@/core/http/confirmation-page';
import { Access } from '@/core/http/decorators/access.decorator';
import { ApiConfirmation } from '@/core/http/decorators/api-confirmation.decorator';
import { ApiErrors } from '@/core/http/decorators/api-responses.decorator';
import {
  ChallengeLinkDto,
  challengeToken,
} from '@/core/http/dto/challenge-link.dto';
import { ConfirmationPipe } from '@/core/http/pipes/confirmation.pipe';
import { ApiEmailChangeResponse } from './decorators/email-change-response.decorator';
import { UserAction } from './decorators/user-action.decorator';
import {
  ChangeEmailDto,
  EmailChallengeDto,
  EmailCodeDto,
  type ConfirmEmailDto,
} from './dto/email-change.dto';
import { UserProfileDto } from './dto/user-profile.dto';
import { EmailChangeService } from './services/email-change.service';

const page = loadConfirmationPage(__dirname, 'email-change.html');

@ApiTags('Users')
@ApiParam({
  name: 'userId',
  schema: { type: 'string', pattern: userIdPattern.source },
})
@ApiErrors(400, 409, 429)
@Controller('users/:userId/email-change')
export class EmailChangeController {
  constructor(private readonly changes: EmailChangeService) {}

  @Post()
  @HttpCode(202)
  @ApiEmailChangeResponse()
  @UserAction('update')
  start(@Param('userId') id: string, @Body() body: ChangeEmailDto) {
    return this.changes.send(id, body);
  }

  @Post('resend')
  @HttpCode(202)
  @ApiEmailChangeResponse()
  @UserAction('update')
  resend(@Param('userId') id: string, @Body() body: EmailChallengeDto) {
    return this.changes.send(id, body);
  }

  @Post('confirm')
  @HttpCode(200)
  @UserAction('update')
  @ApiConfirmation(challengeToken, 'challengeId')
  @ApiOkResponse({ type: UserProfileDto })
  confirm(
    @Param('userId') id: string,
    @Body(new ConfirmationPipe(EmailCodeDto, ChallengeLinkDto))
    body: ConfirmEmailDto,
  ) {
    return this.changes.confirm(id, body);
  }

  @Get('confirm')
  @Access({ type: 'public' })
  @ApiExcludeEndpoint()
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Content-Security-Policy', page.csp)
  @Header('Referrer-Policy', 'no-referrer')
  confirmationPage() {
    return page.html;
  }
}
